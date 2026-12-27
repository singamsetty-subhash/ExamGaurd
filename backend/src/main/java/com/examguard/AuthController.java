package com.examguard;

import com.examguard.ApiErrors.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    // BCrypt reads at most 72 bytes, so passwords are capped there.
    record Register(@NotBlank @Size(max = 120) String fullName, @NotBlank @Size(max = 40) String studentId,
                    @NotBlank @Email @Size(max = 190) String email, @NotNull @Size(min = 10, max = 72) String password,
                    @NotBlank @Size(max = 100) String department, @NotBlank @Size(max = 160) String institution) {}
    record Login(@NotBlank String email, @NotNull @Size(max = 72) String password) {}
    record ChangePassword(@NotNull @Size(max = 72) String current, @NotNull @Size(min = 10, max = 72) String next) {}
    record Session(String accessToken, String fullName, String role, boolean mustChangePassword) {}

    private final UserRepository users;
    private final StudentProfileRepository profiles;
    private final RefreshTokenRepository tokens;
    private final PasswordEncoder encoder;
    private final JwtService jwt;
    private final boolean secure;
    private final boolean autoApprove;

    AuthController(UserRepository users, StudentProfileRepository profiles, RefreshTokenRepository tokens,
                   PasswordEncoder encoder, JwtService jwt,
                   @Value("${app.cookie-secure}") boolean secure,
                   @Value("${app.auto-approve-students:true}") boolean autoApprove) {
        this.users = users; this.profiles = profiles; this.tokens = tokens;
        this.encoder = encoder; this.jwt = jwt; this.secure = secure;
        this.autoApprove = autoApprove;
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Map<String, String> register(@Valid @RequestBody Register r) {
        String email = r.email().trim().toLowerCase(Locale.ROOT);
        if (users.existsByEmail(email) || profiles.existsByInstitutionAndStudentId(r.institution().trim(), r.studentId().trim()))
            throw new ApiException(HttpStatus.CONFLICT, "Email or student ID is already registered");
        User u = new User();
        u.roleId = User.STUDENT;
        u.fullName = r.fullName().trim();
        u.email = email;
        u.passwordHash = encoder.encode(r.password());
        if (autoApprove) u.status = User.Status.APPROVED;
        users.save(u);
        StudentProfile p = new StudentProfile();
        p.userId = u.id;
        p.studentId = r.studentId().trim();
        p.department = r.department().trim();
        p.institution = r.institution().trim();
        profiles.save(p);
        return Map.of("status", u.status.name());
    }

    @PostMapping("/login")
    @Transactional
    ResponseEntity<Session> login(@Valid @RequestBody Login r) {
        User u = users.findByEmail(r.email().trim().toLowerCase(Locale.ROOT)).orElse(null);
        if (u == null || !encoder.matches(r.password(), u.passwordHash))
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Incorrect email or password");
        requireApproved(u);
        return session(u, UUID.randomUUID().toString());
    }

    // noRollbackFor: the family revocation must commit even though we reject the request.
    @PostMapping("/refresh")
    @Transactional(noRollbackFor = ApiException.class)
    ResponseEntity<Session> refresh(@CookieValue(name = "refresh", required = false) String raw) {
        RefreshToken t = raw == null ? null : tokens.findByTokenHash(hash(raw)).orElse(null);
        if (t == null) throw expired();
        if (t.revokedAt != null) {            // a rotated token was replayed
            tokens.revokeFamily(t.familyId, Instant.now());
            throw expired();
        }
        if (t.expiresAt.isBefore(Instant.now())) throw expired();
        User u = users.findById(t.userId).orElseThrow(this::expired);
        requireApproved(u);
        t.revokedAt = Instant.now();
        return session(u, t.familyId);
    }

    @PostMapping("/logout")
    @Transactional
    ResponseEntity<Void> logout(@CookieValue(name = "refresh", required = false) String raw) {
        if (raw != null)
            tokens.findByTokenHash(hash(raw)).ifPresent(t -> tokens.revokeFamily(t.familyId, Instant.now()));
        return ResponseEntity.noContent().header(HttpHeaders.SET_COOKIE, cookie("", Duration.ZERO)).build();
    }

    @PostMapping("/change-password")
    @Transactional
    ResponseEntity<Session> changePassword(Authentication auth, @Valid @RequestBody ChangePassword r) {
        User u = users.findById((Long) auth.getPrincipal()).orElseThrow(this::expired);
        if (!encoder.matches(r.current(), u.passwordHash) || r.current().equals(r.next()))
            throw new ApiException(HttpStatus.BAD_REQUEST, "Check your current password and choose a new one");
        u.passwordHash = encoder.encode(r.next());
        u.mustChangePassword = false;
        users.save(u);
        tokens.revokeUser(u.id, Instant.now());
        return session(u, UUID.randomUUID().toString());
    }

    private ResponseEntity<Session> session(User u, String family) {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        String raw = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        RefreshToken t = new RefreshToken();
        t.userId = u.id;
        t.familyId = family;
        t.tokenHash = hash(raw);
        t.expiresAt = Instant.now().plus(Duration.ofDays(7));
        tokens.save(t);
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, cookie(raw, Duration.ofDays(7)))
                .body(new Session(jwt.issue(u.id), u.fullName, u.role(), u.mustChangePassword));
    }

    private String cookie(String value, Duration age) {
        return ResponseCookie.from("refresh", value).httpOnly(true).secure(secure)
                .sameSite(secure ? "None" : "Strict").path("/api/auth").maxAge(age).build().toString();
    }

    private void requireApproved(User u) {
        if (u.status != User.Status.APPROVED)
            throw new ApiException(HttpStatus.FORBIDDEN, switch (u.status) {
                case PENDING_APPROVAL -> "Your account is waiting for approval";
                case REJECTED -> "Your registration was rejected";
                default -> "Your account is suspended";
            });
    }

    private ApiException expired() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "Please sign in again");
    }

    private static String hash(String raw) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(raw.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
