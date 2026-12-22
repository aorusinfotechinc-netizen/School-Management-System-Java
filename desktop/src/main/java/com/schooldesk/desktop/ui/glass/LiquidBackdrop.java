package com.schooldesk.desktop.ui.glass;

import java.util.ArrayList;
import java.util.List;
import javafx.animation.Animation;
import javafx.animation.Interpolator;
import javafx.animation.TranslateTransition;
import javafx.scene.effect.GaussianBlur;
import javafx.scene.layout.Pane;
import javafx.scene.paint.Color;
import javafx.scene.paint.CycleMethod;
import javafx.scene.paint.RadialGradient;
import javafx.scene.paint.Stop;
import javafx.scene.shape.Circle;
import javafx.util.Duration;

/**
 * Calm navy-to-blue gradient backdrop with slowly drifting translucent color shapes
 * for the liquid glass aesthetic. Pure JavaFX (no WebView).
 */
public class LiquidBackdrop extends Pane {
    private final List<TranslateTransition> animations = new ArrayList<>();
    private final List<Circle> blobs = new ArrayList<>();
    private boolean reducedEffects;

    public LiquidBackdrop() {
        getStyleClass().add("liquid-backdrop");
        setPickOnBounds(false);

        Circle c1 = makeBlob(240, Color.web("#3B82F6", 0.32), 180, 140);
        Circle c2 = makeBlob(290, Color.web("#0EA5E9", 0.24), 860, 560);
        Circle c3 = makeBlob(210, Color.web("#6366F1", 0.22), 920, 120);

        blobs.addAll(List.of(c1, c2, c3));
        getChildren().addAll(blobs);

        animations.add(drift(c1, 70, 48, 16));
        animations.add(drift(c2, -85, -42, 20));
        animations.add(drift(c3, -55, 65, 18));

        widthProperty().addListener((obs, o, n) -> repositionBlobs());
        heightProperty().addListener((obs, o, n) -> repositionBlobs());
        playAnimations();
    }

    public void setReducedEffects(boolean reduced) {
        this.reducedEffects = reduced;
        for (Circle b : blobs) {
            b.setVisible(!reduced);
        }
        if (reduced) {
            animations.forEach(Animation::pause);
        } else {
            playAnimations();
        }
    }

    public boolean isReducedEffects() {
        return reducedEffects;
    }

    private void playAnimations() {
        if (!reducedEffects) {
            animations.forEach(Animation::play);
        }
    }

    private void repositionBlobs() {
        double w = Math.max(800, getWidth());
        double h = Math.max(600, getHeight());
        blobs.get(0).setCenterX(w * 0.16);
        blobs.get(0).setCenterY(h * 0.22);
        blobs.get(1).setCenterX(w * 0.78);
        blobs.get(1).setCenterY(h * 0.78);
        blobs.get(2).setCenterX(w * 0.84);
        blobs.get(2).setCenterY(h * 0.20);
    }

    private Circle makeBlob(double radius, Color centerColor, double cx, double cy) {
        Circle circle = new Circle(cx, cy, radius);
        circle.setFill(new RadialGradient(
                0, 0, 0.5, 0.5, 0.5, true, CycleMethod.NO_CYCLE,
                new Stop(0, centerColor),
                new Stop(1, Color.TRANSPARENT)
        ));
        circle.setEffect(new GaussianBlur(65));
        circle.setManaged(false);
        return circle;
    }

    private TranslateTransition drift(Circle node, double dx, double dy, double seconds) {
        TranslateTransition tt = new TranslateTransition(Duration.seconds(seconds), node);
        tt.setFromX(0);
        tt.setFromY(0);
        tt.setToX(dx);
        tt.setToY(dy);
        tt.setAutoReverse(true);
        tt.setCycleCount(Animation.INDEFINITE);
        tt.setInterpolator(Interpolator.EASE_BOTH);
        return tt;
    }
}
