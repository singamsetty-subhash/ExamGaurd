package com.examguard;

import java.util.Optional;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserRepository extends JpaRepository<User, Long> {
    Optional<User> findByEmail(String email);
    boolean existsByEmail(String email);
    boolean existsByRoleId(short roleId);
    Page<User> findByRoleId(short roleId, Pageable page);
    Page<User> findByRoleIdAndStatus(short roleId, User.Status status, Pageable page);
}
