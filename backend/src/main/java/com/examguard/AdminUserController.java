package com.examguard;

import com.examguard.ApiErrors.ApiException;
import com.examguard.User.Status;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.*;
import org.springframework.data.domain.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/admin")
public class AdminUserController {
    record Decision(@NotNull Status status) {}
    record NewPassword(@NotNull @Size(min = 10, max = 72) String password) {}
    record NewAdmin(@NotBlank String fullName, @NotBlank @Email String email,
                    @NotNull @Size(min = 12, max = 72) String password) {}
    record Row(Long id, String fullName, String email, Status status,
               String studentId, String department, String institution) {}
    record Result(List<Row> items, int totalPages) {}

    private final UserRepository users;
    private final StudentProfileRepository profiles;
    private final RefreshTokenRepository tokens;
    private final PasswordEncoder encoder;

    AdminUserController(UserRepository users, StudentProfileRepository profiles,
                        RefreshTokenRepository tokens, PasswordEncoder encoder) {
        this.users = users; this.profiles = profiles; this.tokens = tokens; this.encoder = encoder;
    }

    @GetMapping("/users")
    Result list(@RequestParam(required = false) Status status, @RequestParam(defaultValue = "0") int page) {
        var pageable = PageRequest.of(Math.max(page, 0), 20, Sort.by("id").descending());
        Page<User> found = status == null ? users.findByRoleId(User.STUDENT, pageable)
                : users.findByRoleIdAndStatus(User.STUDENT, status, pageable);
        var rows = found.stream().map(u -> {
            StudentProfile p = profiles.findById(u.id).orElseThrow();
            return new Row(u.id, u.fullName, u.email, u.status, p.studentId, p.department, p.institution);
        }).toList();
        return new Result(rows, found.getTotalPages());
    }

    @PatchMapping("/users/{id}/approval")
    @Transactional
    void decide(@PathVariable Long id, @Valid @RequestBody Decision d) {
        User u = student(id);
        boolean allowed = switch (d.status()) {
            case APPROVED -> u.status != Status.APPROVED;
            case REJECTED -> u.status == Status.PENDING_APPROVAL;
            case SUSPENDED -> u.status == Status.APPROVED;
            case PENDING_APPROVAL -> false;
        };
        if (!allowed) throw new ApiException(HttpStatus.CONFLICT, "That status change is not allowed");
        u.status = d.status();
        if (u.status != Status.APPROVED) tokens.revokeUser(id, Instant.now());
    }

    @PostMapping("/users/{id}/password")
    @Transactional
    void reset(@PathVariable Long id, @Valid @RequestBody NewPassword body) {
        User u = student(id);
        u.passwordHash = encoder.encode(body.password());
        u.mustChangePassword = true;
        tokens.revokeUser(id, Instant.now());
    }

    @PostMapping("/admins")
    @ResponseStatus(HttpStatus.CREATED)
    void createAdmin(@Valid @RequestBody NewAdmin body) {
        User u = new User();
        u.roleId = User.ADMIN;
        u.fullName = body.fullName().trim();
        u.email = body.email().trim().toLowerCase(Locale.ROOT);
        u.passwordHash = encoder.encode(body.password());
        u.status = Status.APPROVED;
        u.mustChangePassword = true;
        users.save(u);
    }

    private User student(Long id) {
        return users.findById(id).filter(u -> u.roleId == User.STUDENT)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Student not found"));
    }
}
