package com.schooldesk.server.security;

import com.schooldesk.common.domain.AccessGroupCode;
import com.schooldesk.common.domain.AccountStatus;
import com.schooldesk.common.domain.RoleCode;
import com.schooldesk.server.entity.UserEntity;
import com.schooldesk.server.repository.UserRepository;
import io.jsonwebtoken.Claims;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class JwtAuthFilter extends OncePerRequestFilter {
    private final JwtService jwtService;
    private final UserRepository userRepository;

    public JwtAuthFilter(JwtService jwtService, UserRepository userRepository) {
        this.jwtService = jwtService;
        this.userRepository = userRepository;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ")) {
            String token = header.substring(7).trim();
            try {
                Claims claims = jwtService.parseAndValidate(token, "ACCESS");
                UUID userId = UUID.fromString(claims.getSubject());
                long tokenVersion = claims.get("tv", Number.class).longValue();
                UserEntity user = userRepository.findById(userId).orElse(null);
                if (user == null || user.getStatus() == AccountStatus.REVOKED) {
                    writeRevoked(response, "ACCOUNT_REVOKED", "This account has been revoked. Please contact the school.");
                    return;
                }
                if (user.getTokenVersion() != tokenVersion) {
                    writeRevoked(response, "TOKEN_REVOKED", "Your session expired after a security change. Sign in again.");
                    return;
                }
                if (user.getStatus() == AccountStatus.ACTIVE) {
                    List<AccessGroupCode> groups = user.getAccessGroups().stream()
                            .map(g -> AccessGroupCode.valueOf(g.getCode()))
                            .toList();
                    RoleCode role = RoleCode.valueOf(user.getRole().getCode());
                    AuthenticatedUser principal = new AuthenticatedUser(
                            user.getId(),
                            user.getEmail(),
                            user.getLoginType(),
                            user.getDisplayName(),
                            role,
                            groups,
                            user.isMustChangePassword(),
                            user.getLinkedStaffId(),
                            user.getLinkedStudentId()
                    );
                    List<GrantedAuthority> authorities = new ArrayList<>();
                    authorities.add(new SimpleGrantedAuthority("ROLE_" + role.name()));
                    groups.forEach(g -> authorities.add(new SimpleGrantedAuthority("GROUP_" + g.name())));

                    SecurityContextHolder.getContext().setAuthentication(
                            new UsernamePasswordAuthenticationToken(principal, null, authorities)
                    );
                }
            } catch (Exception ignored) {
                SecurityContextHolder.clearContext();
            }
        }
        filterChain.doFilter(request, response);
    }

    private void writeRevoked(HttpServletResponse response, String code, String message) throws IOException {
        response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        response.setContentType("application/json");
        response.getWriter().write("{\"status\":401,\"code\":\"" + code + "\",\"message\":\"" + message + "\"}");
    }
}
