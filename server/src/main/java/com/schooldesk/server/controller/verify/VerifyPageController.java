package com.schooldesk.server.controller.verify;

import com.schooldesk.server.entity.VerificationTokenEntity;
import com.schooldesk.server.service.auth.ActivationService;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;

@Controller
public class VerifyPageController {
    private final ActivationService activationService;

    public VerifyPageController(ActivationService activationService) {
        this.activationService = activationService;
    }

    @GetMapping("/verify")
    public String showVerifyPage(@RequestParam("token") String rawToken, Model model) {
        VerificationTokenEntity tok = activationService.peekRawToken(rawToken);
        if (tok == null) {
            model.addAttribute("state", "INVALID");
        } else if (tok.getConfirmedAt() != null) {
            model.addAttribute("state", "CONFIRMED");
        } else {
            model.addAttribute("state", "READY");
            model.addAttribute("targetEmail", tok.getTargetEmail());
            model.addAttribute("rawToken", rawToken);
        }
        return "verify-confirm";
    }

    @PostMapping("/verify/confirm")
    public String confirm(@RequestParam("token") String rawToken, Model model) {
        VerificationTokenEntity tok = activationService.confirmRawToken(rawToken);
        model.addAttribute("state", tok == null ? "INVALID" : "CONFIRMED");
        return "verify-confirm";
    }
}
