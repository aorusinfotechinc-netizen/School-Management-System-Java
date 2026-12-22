package com.schooldesk.desktop.ui.controller;

import com.schooldesk.common.validation.ValidationUtils;
import com.schooldesk.desktop.SchoolDeskApp;
import com.schooldesk.desktop.api.ApiClient;
import com.schooldesk.desktop.config.ServerConfigStore;
import com.schooldesk.desktop.ui.glass.GlassPane;
import com.schooldesk.desktop.ui.glass.LiquidBackdrop;
import javafx.application.Platform;
import javafx.fxml.FXML;
import javafx.scene.control.Button;
import javafx.scene.control.CheckBox;
import javafx.scene.control.Label;
import javafx.scene.control.TextField;

public class ServerSetupController {
    @FXML private LiquidBackdrop backdrop;
    @FXML private GlassPane glassCard;
    @FXML private TextField urlField;
    @FXML private CheckBox reducedEffectsBox;
    @FXML private Label statusLabel;
    @FXML private Button testBtn;
    @FXML private Button saveBtn;

    private ServerConfigStore config;
    private ApiClient api;

    public void init(ServerConfigStore config, ApiClient api) {
        this.config = config;
        this.api = api;

        boolean reduced = config.isReducedEffects();
        reducedEffectsBox.setSelected(reduced);
        applyEffects(reduced);
        reducedEffectsBox.selectedProperty().addListener((o, a, b) -> applyEffects(b));

        String existing = config.getServerUrl();
        urlField.setText(existing.isBlank() ? "http://localhost:8080" : existing);
        Platform.runLater(() -> glassCard.setBackdropSource(backdrop));
    }

    private void applyEffects(boolean reduced) {
        backdrop.setReducedEffects(reduced);
        glassCard.setReducedEffects(reduced);
    }

    @FXML
    private void onTestConnection() {
        String raw = urlField.getText().trim();
        String err = ValidationUtils.validateServerUrl(raw);
        if (err != null) {
            showBanner("banner-error", err);
            return;
        }
        testBtn.setDisable(true);
        showBanner("banner-info", "Checking server health...");
        api.checkHealth(raw).thenAccept(ok -> Platform.runLater(() -> {
            testBtn.setDisable(false);
            if (ok) {
                showBanner("banner-success", "Connected to SchoolDesk server successfully.");
            } else {
                showBanner("banner-error", "Could not reach /actuator/health at that address.");
            }
        }));
    }

    @FXML
    private void onSaveAndContinue() {
        String raw = urlField.getText().trim();
        String err = ValidationUtils.validateServerUrl(raw);
        if (err != null) {
            showBanner("banner-error", err);
            return;
        }
        config.setServerUrl(raw);
        config.setReducedEffects(reducedEffectsBox.isSelected());
        SchoolDeskApp.showLogin();
    }

    private void showBanner(String styleClass, String msg) {
        statusLabel.getStyleClass().setAll(styleClass);
        statusLabel.setText(msg);
        statusLabel.setVisible(true);
        statusLabel.setManaged(true);
    }
}
