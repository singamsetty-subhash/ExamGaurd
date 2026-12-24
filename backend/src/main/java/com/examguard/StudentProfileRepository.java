package com.examguard;

import org.springframework.data.jpa.repository.JpaRepository;

public interface StudentProfileRepository extends JpaRepository<StudentProfile, Long> {
    boolean existsByInstitutionAndStudentId(String institution, String studentId);
}
