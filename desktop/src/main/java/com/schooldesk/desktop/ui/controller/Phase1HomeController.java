package com.schooldesk.desktop.ui.controller;

import com.schooldesk.common.domain.AccessGroupCode;
import com.schooldesk.common.domain.InvitationTarget;
import com.schooldesk.common.domain.RoleCode;
import com.schooldesk.common.dto.AuthDtos.AuthTokenResponse;
import com.schooldesk.common.dto.AuthDtos.ChangePasswordRequest;
import com.schooldesk.common.dto.AuthDtos.CreateInvitationRequest;
import com.schooldesk.common.dto.AuthDtos.InvitationResponse;
import com.schooldesk.common.dto.AuthDtos.UserSession;
import com.schooldesk.common.validation.ValidationUtils;
import com.schooldesk.desktop.SchoolDeskApp;
import com.schooldesk.desktop.api.ApiClient;
import com.schooldesk.desktop.config.ServerConfigStore;
import com.schooldesk.desktop.ui.glass.GlassPane;
import com.schooldesk.desktop.ui.glass.LiquidBackdrop;
import java.util.ArrayList;
import java.util.List;
import javafx.application.Platform;
import javafx.fxml.FXML;
import javafx.scene.control.CheckBox;
import javafx.scene.control.ComboBox;
import javafx.scene.control.Label;
import javafx.scene.control.PasswordField;
import javafx.scene.control.TextField;
import javafx.scene.layout.VBox;

public class Phase1HomeController {
    @FXML private LiquidBackdrop backdrop;
    @FXML private GlassPane topBarGlass, mainGlass;
    @FXML private Label userMetaLabel, bannerLabel, suggestedPwdLabel, printedCodeLabel;
    @FXML private VBox forcePwdBox, inviteBox;
    @FXML private PasswordField currPwdField, newPwdField;
    @FXML private ComboBox<InvitationTarget> inviteTargetBox;
    @FXML private TextField inviteNameField, inviteEmailOrScholarField;
    @FXML private CheckBox grpTeaching, grpFees, grpOffice, grpLibrary;

    private ApiClient api;
    private UserSession session;

    public void init(ServerConfigStore config, ApiClient api, UserSession session) {
        this.api = api;
        this.session = session;

        boolean reduced = config.isReducedEffects();
        backdrop.setReducedEffects(reduced);
        topBarGlass.setReducedEffects(reduced);
        mainGlass.setReducedEffects(reduced);

        userMetaLabel.setText(session.displayName() + " · " + session.role().name() + " · " + session.email());
        updateMandatoryPasswordView();
        populateInvitationTargets();

        Platform.runLater(() -> {
            topBarGlass.setBackdropSource(backdrop);
            mainGlass.setBackdropSource(backdrop);
        });
    }

    private void updateMandatoryPasswordView() {
        forcePwdBox.setVisible(false);
        forcePwdBox.setManaged(false);
    }

    private void populateInvitationTargets() {
        List<InvitationTarget> targets = new ArrayList<>();
        if (session.role() == RoleCode.SUPER_ADMIN) {
            targets.add(InvitationTarget.PRINCIPAL);
            targets.add(InvitationTarget.STAFF);
            targets.add(InvitationTarget.STUDENT);
            targets.add(InvitationTarget.PARENT);
        } else if (session.role() == RoleCode.PRINCIPAL) {
            targets.add(InvitationTarget.STAFF);
            targets.add(InvitationTarget.STUDENT);
            targets.add(InvitationTarget.PARENT);
        } else if (session.accessGroups().contains(AccessGroupCode.OFFICE_MANAGEMENT)) {
            targets.add(InvitationTarget.STUDENT);
            targets.add(InvitationTarget.PARENT);
        }
        inviteBox.setVisible(!targets.isEmpty());
        inviteBox.setManaged(!targets.isEmpty());
        if (!targets.isEmpty()) {
            inviteTargetBox.getItems().setAll(targets);
            inviteTargetBox.getSelectionModel().select(0);
        }
    }

    @FXML
    private void onSuggestPwd() {
        String pwd = ValidationUtils.generateStrongPassword(14);
        newPwdField.setText(pwd);
        suggestedPwdLabel.setText("Suggested strong password: " + pwd);
    }

    @FXML
    private void onChangePassword() {
        api.post("/api/v1/auth/change-password",
                new ChangePasswordRequest(currPwdField.getText(), newPwdField.getText()), AuthTokenResponse.class)
                .thenAccept(res -> Platform.runLater(() -> {
                    api.setAccessToken(res.accessToken());
                    this.session = res.user();
                    updateMandatoryPasswordView();
                    showBanner("banner-success", "Password updated. Other active sessions were signed out.");
                }))
                .exceptionally(ex -> { Platform.runLater(() -> showBanner("banner-error", rootMessage(ex))); return null; });
    }

    @FXML
    private void onSendInvitation() {
        InvitationTarget target = inviteTargetBox.getValue();
        String name = inviteNameField.getText().trim();
        String ref = inviteEmailOrScholarField.getText().trim();
        if (target == null || name.isBlank() || ref.isBlank()) {
            showBanner("banner-error", "Fill in target type, full name, and Gmail or Scholar Number.");
            return;
        }
        List<AccessGroupCode> groups = new ArrayList<>();
        if (grpTeaching.isSelected()) groups.add(AccessGroupCode.TEACHING);
        if (grpFees.isSelected()) groups.add(AccessGroupCode.FEES_MANAGEMENT);
        if (grpOffice.isSelected()) groups.add(AccessGroupCode.OFFICE_MANAGEMENT);
        if (grpLibrary.isSelected()) groups.add(AccessGroupCode.LIBRARY);

        boolean isStaff = target == InvitationTarget.PRINCIPAL || target == InvitationTarget.STAFF;
        CreateInvitationRequest req = new CreateInvitationRequest(
                target,
                isStaff ? ref : null,
                name,
                null,
                isStaff ? null : ref,
                groups
        );
        api.post("/api/v1/invitations", req, InvitationResponse.class)
                .thenAccept(res -> Platform.runLater(() -> {
                    inviteNameField.clear();
                    inviteEmailOrScholarField.clear();
                    if (res.oneTimeActivationCode() != null) {
                        printedCodeLabel.getStyleClass().setAll("banner-info");
                        printedCodeLabel.setText("One-time activation code for " + res.scholarNo()
                                + " (" + res.targetType() + "): " + res.oneTimeActivationCode()
                                + " — print and hand this to the student/parent (shown once only).");
                        printedCodeLabel.setVisible(true);
                        printedCodeLabel.setManaged(true);
                    }
                    showBanner("banner-success", "Invitation created for " + res.displayName() + ".");
                }))
                .exceptionally(ex -> { Platform.runLater(() -> showBanner("banner-error", rootMessage(ex))); return null; });
    }

    @FXML
    private void onSignOut() {
        api.clearAccessToken();
        SchoolDeskApp.showLogin();
    }

    private void showBanner(String styleClass, String msg) {
        bannerLabel.getStyleClass().setAll(styleClass);
        bannerLabel.setText(msg);
        bannerLabel.setVisible(true);
        bannerLabel.setManaged(true);
    }

    private String rootMessage(Throwable ex) {
        Throwable cur = ex;
        while (cur.getCause() != null) cur = cur.getCause();
        return cur.getMessage() == null ? "Request failed." : cur.getMessage();
    }
}
