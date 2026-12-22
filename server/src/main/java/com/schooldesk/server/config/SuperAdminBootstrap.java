package com.schooldesk.server.config;

import com.schooldesk.common.domain.AccountStatus;
import com.schooldesk.common.domain.LogCategory;
import com.schooldesk.common.domain.LoginType;
import com.schooldesk.common.validation.ValidationUtils;
import com.schooldesk.server.entity.RoleEntity;
import com.schooldesk.server.entity.UserEntity;
import com.schooldesk.server.repository.RoleRepository;
import com.schooldesk.server.repository.UserRepository;
import com.schooldesk.server.service.log.AuditLogService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class SuperAdminBootstrap implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(SuperAdminBootstrap.class);

    private final UserRepository userRepository;
    private final RoleRepository roleRepository;
    private final PasswordEncoder passwordEncoder;
    private final AuditLogService auditLogService;
    private final String superAdminGmail;
    private final String superAdminPassword;
    private final String resetGmail;
    private final String resetConfirm;

    public SuperAdminBootstrap(
            UserRepository userRepository,
            RoleRepository roleRepository,
            PasswordEncoder passwordEncoder,
            AuditLogService auditLogService,
            @Value("${schooldesk.bootstrap.superadmin-gmail:}") String superAdminGmail,
            @Value("${schooldesk.bootstrap.superadmin-password:}") String superAdminPassword,
            @Value("${schooldesk.bootstrap.reset-superadmin-gmail:}") String resetGmail,
            @Value("${schooldesk.bootstrap.reset-superadmin-confirm:}") String resetConfirm
    ) {
        this.userRepository = userRepository;
        this.roleRepository = roleRepository;
        this.passwordEncoder = passwordEncoder;
        this.auditLogService = auditLogService;
        this.superAdminGmail = ValidationUtils.normalizeEmail(superAdminGmail);
        this.superAdminPassword = superAdminPassword;
        this.resetGmail = ValidationUtils.normalizeEmail(resetGmail);
        this.resetConfirm = resetConfirm == null ? "" : resetConfirm.trim();
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (!userRepository.existsByRoleCode("SUPER_ADMIN")) {
            if (!ValidationUtils.isValidEmail(superAdminGmail) || superAdminPassword == null || superAdminPassword.length() < 10) {
                log.warn("No Super Admin exists yet. Set SUPERADMIN_GMAIL and SUPERADMIN_PASSWORD (10+ chars) to bootstrap.");
                return;
            }
            RoleEntity superAdminRole = roleRepository.findByCode("SUPER_ADMIN")
                    .orElseThrow(() -> new IllegalStateException("SUPER_ADMIN role missing from database."));
            UserEntity admin = new UserEntity();
            admin.setEmail(superAdminGmail);
            admin.setLoginType(LoginType.TEACHER);
            admin.setPasswordHash(passwordEncoder.encode(superAdminPassword));
            admin.setDisplayName("Super Administrator");
            admin.setRole(superAdminRole);
            admin.setMustChangePassword(false);
            admin.setStatus(AccountStatus.ACTIVE);
            userRepository.save(admin);

            auditLogService.recordSystem(
                    LogCategory.ACTIVITY, "bootstrap", "SYSTEM",
                    "SEED_SUPER_ADMIN", "auth", superAdminGmail, "INFO",
                    "Bootstrapped initial Super Admin account."
            );
            log.info("Initial Super Admin bootstrapped for {}.",
                    ValidationUtils.maskEmail(superAdminGmail));
        }

        // One-time lost Super Admin Gmail recovery via explicit env vars
        if ("YES".equalsIgnoreCase(resetConfirm) && ValidationUtils.isValidEmail(resetGmail)) {
            userRepository.findFirstByRoleCode("SUPER_ADMIN").ifPresent(admin -> {
                if (!admin.getEmail().equalsIgnoreCase(resetGmail)) {
                    String oldMasked = ValidationUtils.maskEmail(admin.getEmail());
                    admin.setEmail(resetGmail);
                    admin.setTokenVersion(admin.getTokenVersion() + 1);
                    admin.setStatus(AccountStatus.ACTIVE);
                    userRepository.save(admin);
                    auditLogService.recordSystem(
                            LogCategory.ACTIVITY, "server-env", "SYSTEM",
                            "RESET_SUPER_ADMIN_GMAIL", "auth", ValidationUtils.maskEmail(resetGmail), "WARN",
                            "One-time Super Admin Gmail reset from " + oldMasked + ". Remove RESET_SUPERADMIN_* env vars now."
                    );
                    log.warn("Super Admin Gmail reset executed. Remove RESET_SUPERADMIN_GMAIL and RESET_SUPERADMIN_CONFIRM immediately.");
                }
            });
        }
    }
}
