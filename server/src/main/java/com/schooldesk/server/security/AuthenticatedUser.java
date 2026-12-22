package com.schooldesk.server.security;

import com.schooldesk.common.domain.AccessGroupCode;
import com.schooldesk.common.domain.LoginType;
import com.schooldesk.common.domain.RoleCode;
import java.util.List;
import java.util.UUID;

public record AuthenticatedUser(
        UUID id,
        String email,
        LoginType loginType,
        String displayName,
        RoleCode role,
        List<AccessGroupCode> accessGroups,
        boolean mustChangePassword,
        UUID linkedStaffId,
        UUID linkedStudentId
) {
    public boolean hasGroup(AccessGroupCode group) {
        return accessGroups.contains(group);
    }
}
