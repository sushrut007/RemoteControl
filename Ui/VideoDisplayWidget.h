#pragma once

#include <QLabel>
#include <QPoint>
#include <QRect>
#include <QSize>
#include <QWidget>

class QBoxLayout;
class QEvent;
class QFrame;
class QPushButton;

class VideoDisplayWidget;

class DetachedPreviewWindow : public QWidget
{
    Q_OBJECT

public:
    explicit DetachedPreviewWindow(VideoDisplayWidget *video, QWidget *parent = nullptr);

    void updateAspectForStreamSize(const QSize &streamSize, bool forceResize = false);
    bool isPinnedOnTop() const { return m_pinnedOnTop; }
    void setPinnedOnTop(bool pinned);

signals:
    void reattachRequested();

protected:
    bool eventFilter(QObject *watched, QEvent *event) override;
    void closeEvent(QCloseEvent *event) override;
    void enterEvent(QEnterEvent *event) override;
    void leaveEvent(QEvent *event) override;
    void resizeEvent(QResizeEvent *event) override;
    void mousePressEvent(QMouseEvent *event) override;
    void mouseMoveEvent(QMouseEvent *event) override;
    void mouseReleaseEvent(QMouseEvent *event) override;
#ifdef _WIN32
    bool nativeEvent(const QByteArray &eventType, void *message, qintptr *result) override;
#endif

private:
    void positionOverlay();
    void updateOverlayVisibility();
    double targetAspectRatio() const;

    VideoDisplayWidget *m_video = nullptr;
    QFrame *m_overlayBar = nullptr;
    QLabel *m_dragHandle = nullptr;
    QPushButton *m_pinBtn = nullptr;
    QPushButton *m_dockBtn = nullptr;
    QPushButton *m_closeBtn = nullptr;
    QSize m_aspectSize = QSize(16, 9);
    bool m_pinnedOnTop = true;
    bool m_draggingWindow = false;
    QPoint m_dragOffset;
};

class VideoDisplayWidget : public QWidget
{
    Q_OBJECT

public:
    enum class PreviewMode { RemotePeer, HostLocal, SharingPaused, HostSharingPaused, HostDeparted };

    explicit VideoDisplayWidget(QWidget *parent = nullptr);
    ~VideoDisplayWidget() override;

    void setFrame(const QImage &frame);
    void clearFrame();
    void showPlaceholder();
    const QImage &frame() const { return m_frame; }
    QSize effectiveStreamSize() const;
    void setPreviewMode(PreviewMode mode);
    void setStreamSize(const QSize &size);
    void setRemoteControlEnabled(bool enabled);

    bool isFullscreen() const { return m_fullscreenActive; }
    void toggleFullscreen();
    void exitFullscreenIfActive();

    bool isDetached() const { return m_detachedActive; }
    void toggleDetached();
    void exitDetachedIfActive();

signals:
    void mouseMoveNormalized(uint16_t nx, uint16_t ny);
    void mouseButtonNormalized(uint8_t button, bool down, uint16_t nx, uint16_t ny);
    void wheelNormalized(int16_t delta, uint16_t nx, uint16_t ny);
    void keyEvent(uint16_t vk, bool down, bool extended);
    void textInput(const QString &text);
    void fullscreenChanged(bool active);
    void detachedChanged(bool detached);

protected:
    bool focusNextPrevChild(bool next) override;
    void resizeEvent(QResizeEvent *event) override;
    void mouseMoveEvent(QMouseEvent *event) override;
    void mousePressEvent(QMouseEvent *event) override;
    void mouseReleaseEvent(QMouseEvent *event) override;
    void wheelEvent(QWheelEvent *event) override;
    void keyPressEvent(QKeyEvent *event) override;
    void keyReleaseEvent(QKeyEvent *event) override;

private:
    QRect videoContentRect() const;
    bool mapPointerToNormalized(int x, int y, uint16_t *outX, uint16_t *outY) const;
    void applySurfaceStyle();

    QLabel *m_label = nullptr;
    QImage m_frame;
    QSize m_streamSize = QSize(1920, 1080);
    bool m_controlEnabled = false;
    PreviewMode m_previewMode = PreviewMode::RemotePeer;

    bool m_fullscreenActive = false;
    bool m_detachedActive = false;
    DetachedPreviewWindow *m_detachedWindow = nullptr;

    QWidget *m_parentBeforeModal = nullptr;
    QBoxLayout *m_layoutBeforeModal = nullptr;
    int m_layoutIndexBefore = -1;
    int m_layoutStretchBefore = 1;
};
