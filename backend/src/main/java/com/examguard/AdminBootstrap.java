package com.examguard;

import java.util.Locale;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

@Component
public class AdminBootstrap implements ApplicationRunner {
    private final UserRepository users;
    private final PasswordEncoder encoder;
    private final String email, password;
    private final boolean cookieSecure;

    AdminBootstrap(UserRepository users, PasswordEncoder encoder,
                   @Value("${app.admin-email}") String email, @Value("${app.admin-password}") String password,
                   @Value("${app.cookie-secure:true}") boolean cookieSecure) {
        this.users = users; this.encoder = encoder; this.email = email; this.password = password;
        this.cookieSecure = cookieSecure;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (users.existsByRoleId(User.ADMIN) || email.isBlank()) return;
        if (password.isBlank()) throw new IllegalStateException("ADMIN_PASSWORD is required");
        if (cookieSecure && password.length() < 12) throw new IllegalStateException("ADMIN_PASSWORD needs 12+ characters");
        User u = new User();
        u.roleId = User.ADMIN;
        u.fullName = "Administrator";
        u.email = email.trim().toLowerCase(Locale.ROOT);
        u.passwordHash = encoder.encode(password);
        u.status = User.Status.APPROVED;
        users.save(u);
    }
}
