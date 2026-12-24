package com.examguard;

import jakarta.persistence.*;

@Entity
@Table(name = "users")
public class User {
    public static final short ADMIN = 1, STUDENT = 2;
    public enum Status { PENDING_APPROVAL, APPROVED, REJECTED, SUSPENDED }

    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) public Long id;
    @Column(name = "role_id") public short roleId;
    @Column(name = "full_name") public String fullName;
    public String email;
    @Column(name = "password_hash") public String passwordHash;
    @Enumerated(EnumType.STRING) public Status status = Status.PENDING_APPROVAL;
    @Column(name = "must_change_password") public boolean mustChangePassword;

    public String role() { return roleId == ADMIN ? "ADMIN" : "STUDENT"; }
}
