package com.schooldesk.desktop.config;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Properties;

public class ServerConfigStore {
    private static final String KEY_SERVER_URL = "server.url";
    private static final String KEY_REDUCED_EFFECTS = "ui.reducedEffects";
    private final Path configFile;
    private final Properties props = new Properties();

    public ServerConfigStore() {
        String localAppData = System.getenv("LOCALAPPDATA");
        Path baseDir = (localAppData != null && !localAppData.isBlank())
                ? Path.of(localAppData, "SchoolDesk")
                : Path.of(System.getProperty("user.home"), ".schooldesk");
        this.configFile = baseDir.resolve("config.properties");
        load();
    }

    public String getServerUrl() {
        return props.getProperty(KEY_SERVER_URL, "").trim();
    }

    public void setServerUrl(String url) {
        String cleaned = url == null ? "" : url.trim();
        while (cleaned.endsWith("/")) {
            cleaned = cleaned.substring(0, cleaned.length() - 1);
        }
        props.setProperty(KEY_SERVER_URL, cleaned);
        save();
    }

    public boolean isReducedEffects() {
        return Boolean.parseBoolean(props.getProperty(KEY_REDUCED_EFFECTS, "false"));
    }

    public void setReducedEffects(boolean reduced) {
        props.setProperty(KEY_REDUCED_EFFECTS, Boolean.toString(reduced));
        save();
    }

    private void load() {
        if (!Files.exists(configFile)) return;
        try (InputStream in = Files.newInputStream(configFile)) {
            props.load(in);
        } catch (IOException ignored) {
        }
    }

    private void save() {
        try {
            Files.createDirectories(configFile.getParent());
            try (OutputStream out = Files.newOutputStream(configFile)) {
                props.store(out, "SchoolDesk Client Settings");
            }
        } catch (IOException e) {
            throw new IllegalStateException("Could not save client settings to disk.", e);
        }
    }
}
