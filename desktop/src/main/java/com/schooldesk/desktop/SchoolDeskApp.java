package com.schooldesk.desktop;

import com.schooldesk.desktop.api.ApiClient;
import com.schooldesk.desktop.config.ServerConfigStore;
import com.schooldesk.desktop.ui.controller.LoginController;
import com.schooldesk.desktop.ui.controller.Phase1HomeController;
import com.schooldesk.desktop.ui.controller.ServerSetupController;
import com.schooldesk.common.dto.AuthDtos.UserSession;
import java.io.IOException;
import javafx.application.Application;
import javafx.fxml.FXMLLoader;
import javafx.scene.Parent;
import javafx.scene.Scene;
import javafx.stage.Stage;

public class SchoolDeskApp extends Application {
    private static Stage primaryStage;
    private static ServerConfigStore configStore;
    private static ApiClient apiClient;

    public static void main(String[] args) {
        launch(args);
    }

    @Override
    public void start(Stage stage) {
        primaryStage = stage;
        configStore = new ServerConfigStore();
        apiClient = new ApiClient(configStore);

        stage.setTitle("SchoolDesk");
        stage.setMinWidth(980);
        stage.setMinHeight(640);

        if (configStore.getServerUrl().isBlank()) {
            showServerSetup();
        } else {
            showLogin();
        }
        stage.show();
    }

    public static ServerConfigStore config() {
        return configStore;
    }

    public static ApiClient api() {
        return apiClient;
    }

    public static void showServerSetup() {
        try {
            FXMLLoader loader = new FXMLLoader(SchoolDeskApp.class.getResource("/fxml/server-setup.fxml"));
            Parent root = loader.load();
            ServerSetupController ctrl = loader.getController();
            ctrl.init(configStore, apiClient);
            setScene(root, 1080, 680);
        } catch (IOException e) {
            throw new IllegalStateException("Failed to load server setup screen.", e);
        }
    }

    public static void showLogin() {
        try {
            FXMLLoader loader = new FXMLLoader(SchoolDeskApp.class.getResource("/fxml/login.fxml"));
            Parent root = loader.load();
            LoginController ctrl = loader.getController();
            ctrl.init(configStore, apiClient);
            setScene(root, 1180, 740);
        } catch (IOException e) {
            throw new IllegalStateException("Failed to load login screen.", e);
        }
    }

    public static void showPhase1Home(UserSession session) {
        try {
            FXMLLoader loader = new FXMLLoader(SchoolDeskApp.class.getResource("/fxml/phase1-home.fxml"));
            Parent root = loader.load();
            Phase1HomeController ctrl = loader.getController();
            ctrl.init(configStore, apiClient, session);
            setScene(root, 1220, 760);
        } catch (IOException e) {
            throw new IllegalStateException("Failed to load home screen.", e);
        }
    }

    private static void setScene(Parent root, double width, double height) {
        String css = SchoolDeskApp.class.getResource("/css/schooldesk-glass.css").toExternalForm();
        if (primaryStage.getScene() == null) {
            Scene scene = new Scene(root, width, height);
            scene.getStylesheets().add(css);
            primaryStage.setScene(scene);
        } else {
            primaryStage.getScene().setRoot(root);
            if (!primaryStage.getScene().getStylesheets().contains(css)) {
                primaryStage.getScene().getStylesheets().add(css);
            }
        }
    }
}
