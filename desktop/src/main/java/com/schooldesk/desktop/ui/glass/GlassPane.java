package com.schooldesk.desktop.ui.glass;

import javafx.animation.Interpolator;
import javafx.animation.TranslateTransition;
import javafx.geometry.Bounds;
import javafx.geometry.Rectangle2D;
import javafx.scene.Node;
import javafx.scene.SnapshotParameters;
import javafx.scene.effect.DropShadow;
import javafx.scene.effect.GaussianBlur;
import javafx.scene.image.ImageView;
import javafx.scene.image.WritableImage;
import javafx.scene.layout.Pane;
import javafx.scene.layout.StackPane;
import javafx.scene.paint.Color;
import javafx.scene.paint.CycleMethod;
import javafx.scene.paint.LinearGradient;
import javafx.scene.paint.Stop;
import javafx.scene.shape.Rectangle;
import javafx.util.Duration;

/**
 * Reusable Liquid Glass container (pure JavaFX, no WebView):
 * - Blurred snapshot of the backdrop directly behind this pane
 * - Translucent white fill (12–20% opacity)
 * - 1 px light edge border + top highlight + soft drop shadow + 12 px radius
 * - Diagonal light sweep on hover
 * - Respects reducedEffects toggle for slower PCs
 */
public class GlassPane extends StackPane {
    private static final double RADIUS = 12.0;

    private final ImageView blurBackdrop = new ImageView();
    private final Rectangle tintLayer = new Rectangle();
    private final Rectangle topHighlight = new Rectangle();
    private final Rectangle sweepLayer = new Rectangle();
    private final Rectangle clipRect = new Rectangle();
    private final StackPane contentHolder = new StackPane();

    private Node backdropSource;
    private boolean reducedEffects;
    private long lastSnapshotMs;

    public GlassPane() {
        getStyleClass().add("glass-pane");
        clipRect.setArcWidth(RADIUS * 2);
        clipRect.setArcHeight(RADIUS * 2);
        setClip(clipRect);

        // Backdrop blur layer
        blurBackdrop.setPreserveRatio(false);
        blurBackdrop.setSmooth(true);
        blurBackdrop.setEffect(new GaussianBlur(18));
        blurBackdrop.setManaged(false);

        // Translucent white tint (16% opacity) + 1px light border
        tintLayer.setArcWidth(RADIUS * 2);
        tintLayer.setArcHeight(RADIUS * 2);
        tintLayer.setFill(Color.rgb(255, 255, 255, 0.16));
        tintLayer.setStroke(Color.rgb(255, 255, 255, 0.30));
        tintLayer.setStrokeWidth(1.0);
        tintLayer.setManaged(false);

        // Gentle specular top highlight
        topHighlight.setHeight(1.5);
        topHighlight.setFill(new LinearGradient(
                0, 0, 1, 0, true, CycleMethod.NO_CYCLE,
                new Stop(0, Color.TRANSPARENT),
                new Stop(0.5, Color.rgb(255, 255, 255, 0.55)),
                new Stop(1, Color.TRANSPARENT)
        ));
        topHighlight.setManaged(false);

        // Diagonal light sweep on hover
        sweepLayer.setManaged(false);
        sweepLayer.setOpacity(0);
        sweepLayer.setFill(new LinearGradient(
                0, 0, 1, 1, true, CycleMethod.NO_CYCLE,
                new Stop(0, Color.TRANSPARENT),
                new Stop(0.45, Color.rgb(255, 255, 255, 0.16)),
                new Stop(0.55, Color.rgb(255, 255, 255, 0.04)),
                new Stop(1, Color.TRANSPARENT)
        ));

        setEffect(new DropShadow(28, 0, 12, Color.rgb(2, 12, 27, 0.42)));

        getChildren().addAll(blurBackdrop, tintLayer, topHighlight, sweepLayer, contentHolder);

        widthProperty().addListener((o, a, b) -> syncGeometry());
        heightProperty().addListener((o, a, b) -> syncGeometry());
        setOnMouseEntered(e -> playHoverSweep());
    }

    public void setBackdropSource(Node source) {
        this.backdropSource = source;
        refreshBackdropSnapshot();
    }

    public void setReducedEffects(boolean reduced) {
        this.reducedEffects = reduced;
        blurBackdrop.setVisible(!reduced);
        sweepLayer.setVisible(!reduced);
        if (reduced) {
            setEffect(null);
            tintLayer.setFill(Color.rgb(18, 42, 74, 0.90));
        } else {
            setEffect(new DropShadow(28, 0, 12, Color.rgb(2, 12, 27, 0.42)));
            tintLayer.setFill(Color.rgb(255, 255, 255, 0.16));
            refreshBackdropSnapshot();
        }
    }

    public void setContent(Node node) {
        contentHolder.getChildren().setAll(node);
    }

    public Node getContent() {
        return contentHolder.getChildren().isEmpty() ? null : contentHolder.getChildren().get(0);
    }

    public StackPane getContentHolder() {
        return contentHolder;
    }

    private void syncGeometry() {
        double w = getWidth();
        double h = getHeight();
        clipRect.setWidth(w);
        clipRect.setHeight(h);
        blurBackdrop.setFitWidth(w);
        blurBackdrop.setFitHeight(h);
        tintLayer.setWidth(Math.max(0, w - 1));
        tintLayer.setHeight(Math.max(0, h - 1));
        tintLayer.setX(0.5);
        tintLayer.setY(0.5);
        topHighlight.setWidth(Math.max(0, w - 24));
        topHighlight.setX(12);
        topHighlight.setY(1.0);
        sweepLayer.setWidth(w * 0.65);
        sweepLayer.setHeight(h);
        sweepLayer.setX(-w * 0.7);
        refreshBackdropSnapshot();
    }

    public void refreshBackdropSnapshot() {
        if (reducedEffects || backdropSource == null || getScene() == null || getWidth() <= 4 || getHeight() <= 4) {
            return;
        }
        long now = System.currentTimeMillis();
        if (now - lastSnapshotMs < 250) return;
        lastSnapshotMs = now;
        try {
            Bounds myScene = localToScene(getBoundsInLocal());
            Bounds srcScene = backdropSource.localToScene(backdropSource.getBoundsInLocal());
            if (myScene == null || srcScene == null) return;
            SnapshotParameters params = new SnapshotParameters();
            params.setViewport(new Rectangle2D(
                    myScene.getMinX() - srcScene.getMinX(),
                    myScene.getMinY() - srcScene.getMinY(),
                    getWidth(),
                    getHeight()
            ));
            params.setFill(Color.TRANSPARENT);
            WritableImage img = backdropSource.snapshot(params, null);
            blurBackdrop.setImage(img);
        } catch (Exception ignored) {
        }
    }

    private void playHoverSweep() {
        if (reducedEffects || getWidth() <= 0) return;
        sweepLayer.setOpacity(1);
        sweepLayer.setTranslateX(0);
        TranslateTransition tt = new TranslateTransition(Duration.millis(680), sweepLayer);
        tt.setFromX(0);
        tt.setToX(getWidth() * 1.9);
        tt.setInterpolator(Interpolator.EASE_OUT);
        tt.setOnFinished(e -> sweepLayer.setOpacity(0));
        tt.play();
    }
}
