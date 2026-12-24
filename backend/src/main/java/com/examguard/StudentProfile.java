package com.examguard;

import jakarta.persistence.*;

@Entity
@Table(name = "student_profiles")
public class StudentProfile {
    @Id @Column(name = "user_id") public Long userId;
    @Column(name = "student_id") public String studentId;
    public String department;
    public String institution;
}
