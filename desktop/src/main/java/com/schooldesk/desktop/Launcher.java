package com.schooldesk.desktop;

/**
 * Non-Application entry point required for shaded JARs and jpackage EXE launchers.
 */
public final class Launcher {
    private Launcher() {}

    public static void main(String[] args) {
        SchoolDeskApp.main(args);
    }
}
