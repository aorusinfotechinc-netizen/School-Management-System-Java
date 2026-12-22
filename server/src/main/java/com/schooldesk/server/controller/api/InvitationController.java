package com.schooldesk.server.controller.api;

import com.schooldesk.common.dto.AuthDtos.CreateInvitationRequest;
import com.schooldesk.common.dto.AuthDtos.InvitationResponse;
import com.schooldesk.common.dto.AuthDtos.SimpleMessageResponse;
import com.schooldesk.server.security.AuthenticatedUser;
import com.schooldesk.server.service.auth.InvitationService;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/invitations")
public class InvitationController {
    private final InvitationService invitationService;

    public InvitationController(InvitationService invitationService) {
        this.invitationService = invitationService;
    }

    @GetMapping
    public List<InvitationResponse> list(@AuthenticationPrincipal AuthenticatedUser user) {
        return invitationService.listForActor(user);
    }

    @PostMapping
    public InvitationResponse create(
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody CreateInvitationRequest req
    ) {
        return invitationService.create(user, req);
    }

    @PostMapping("/{id}/revoke")
    public SimpleMessageResponse revoke(
            @AuthenticationPrincipal AuthenticatedUser user,
            @PathVariable UUID id,
            @RequestBody(required = false) Map<String, String> body
    ) {
        invitationService.revoke(user, id, body == null ? "" : body.getOrDefault("reason", ""));
        return new SimpleMessageResponse(true, "Invitation revoked.");
    }
}
