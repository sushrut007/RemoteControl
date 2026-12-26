#include "VideoDisplayWidget.h"

#include <QApplication>
#include <QBoxLayout>
#include <QCloseEvent>
#include <QEvent>
#include <QFrame>
#include <QGuiApplication>
#include <QHBoxLayout>
#include <QKeyEvent>
#include <QMouseEvent>
#include <QPixmap>
#include <QPushButton>
#include <QResizeEvent>
#include <QScreen>
#include <QSizePolicy>
#include <QVBoxLayout>
#include <QWheelEvent>

#include <cmath>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <windowsx.h>
#endif

// ---------------------------------------------------------------------------
// DetachedPreviewWindow: Always-on-top, zero-black-space, aspect-locked PiP
// ---------------------------------------------------------------------------

DetachedPreviewWindow::DetachedPreviewWindow(VideoDisplayWidget *video, QWidget *parent)
    : QWidget(parent, Qt::Window | Qt::FramelessWindowHint | Qt::WindowStaysOnTopHint)
    , m_video(video)
{
    setObjectName(QStringLiteral("DetachedPreviewWindow"));
    setAttribute(Qt::WA_DeleteOnClose, false);
    setMouseTracking(true);
    setStyleSheet(QStringLiteral("QWidget#DetachedPreviewWindow { background-color: #09090b; border: 1px solid #27272a; }"));

    auto *lay = new QVBoxLayout(this);
    lay->setContentsMargins(0, 0, 0, 0);
    lay->setSpacing(0);
    if (m_video) {
        lay->addWidget(m_video);
        m_video->installEventFilter(this);
    }

    // Hover-only floating control pill (hidden when mouse leaves window)
    m_overlayBar = new QFrame(this);
    m_overlayBar->setObjectName(QStringLiteral("DetachedOverlayBar"));
    m_overlayBar->setStyleSheet(QStringLiteral(
        "QFrame#DetachedOverlayBar {"
        "  background-color: rgba(17, 17, 20, 224);"
        "  border: 1px solid #3f3f46;"
        "  border-radius: 8px;"
        "}"
        "QLabel#DetachedDragHandle {"
        "  color: #a1a1aa;"
        "  font-size: 11px;"
        "  font-weight: 600;"
        "  padding: 0 6px;"
        "  background: transparent;"
        "}"
        "QPushButton {"
        "  background-color: #27272a;"
        "  color: #fafafa;"
        "  border: 1px solid #3f3f46;"
        "  border-radius: 6px;"
        "  padding: 4px 9px;"
        "  font-size: 11px;"
        "  font-weight: 600;"
        "}"
        "QPushButton:hover { background-color: #3f3f46; }"
        "QPushButton:checked { background-color: #3b82f6; border-color: #60a5fa; color: #ffffff; }"));

    auto *barLay = new QHBoxLayout(m_overlayBar);
    barLay->setContentsMargins(6, 4, 6, 4);
    barLay->setSpacing(5);

    m_dragHandle = new QLabel(tr("Move"));
    m_dragHandle->setObjectName(QStringLiteral("DetachedDragHandle"));
    m_dragHandle->setCursor(Qt::SizeAllCursor);
    m_dragHandle->installEventFilter(this);

    m_pinBtn = new QPushButton(tr("On Top"));
    m_pinBtn->setCheckable(true);
    m_pinBtn->setChecked(true);
    connect(m_pinBtn, &QPushButton::toggled, this, &DetachedPreviewWindow::setPinnedOnTop);

    m_dockBtn = new QPushButton(tr("Dock"));
    connect(m_dockBtn, &QPushButton::clicked, this, &DetachedPreviewWindow::reattachRequested);

    m_closeBtn = new QPushButton(tr("×"));
    m_closeBtn->setFixedWidth(26);
    connect(m_closeBtn, &QPushButton::clicked, this, &DetachedPreviewWindow::reattachRequested);

    barLay->addWidget(m_dragHandle);
    barLay->addWidget(m_pinBtn);
    barLay->addWidget(m_dockBtn);
    barLay->addWidget(m_closeBtn);

    m_overlayBar->adjustSize();
    m_overlayBar->hide();
}

void DetachedPreviewWindow::setPinnedOnTop(bool pinned)
{
    if (m_pinnedOnTop == pinned) {
        return;
    }
    m_pinnedOnTop = pinned;
    if (m_pinBtn && m_pinBtn->isChecked() != pinned) {
        m_pinBtn->setChecked(pinned);
    }
    setWindowFlag(Qt::WindowStaysOnTopHint, pinned);
    show();
    raise();
}

double DetachedPreviewWindow::targetAspectRatio() const
{
    const int w = qMax(1, m_aspectSize.width());
    const int h = qMax(1, m_aspectSize.height());
    return double(w) / double(h);
}

void DetachedPreviewWindow::updateAspectForStreamSize(const QSize &streamSize, bool forceResize)
{
    if (!streamSize.isValid() || streamSize.width() <= 0 || streamSize.height() <= 0) {
        return;
    }
    const double oldAr = targetAspectRatio();
    const double newAr = double(streamSize.width()) / double(streamSize.height());
    const bool arChanged = std::abs(oldAr - newAr) > 0.02;
    m_aspectSize = streamSize;

    if (!forceResize && !arChanged) {
        return;
    }

    QRect avail(0, 0, 1280, 720);
    if (QScreen *scr = screen() ? screen() : QGuiApplication::primaryScreen()) {
        avail = scr->availableGeometry();
    }

    int targetW = width();
    int targetH = height();
    if (forceResize || targetW < 180 || targetH < 180) {
        if (newAr < 1.0) {
            // Portrait stream (e.g. Android phone)
            targetH = qBound(360, int(avail.height() * 0.68), 820);
            targetW = qMax(200, int(std::round(double(targetH) * newAr)));
        } else {
            // Landscape stream (e.g. Windows PC)
            targetW = qBound(440, int(avail.width() * 0.45), 960);
            targetH = qMax(220, int(std::round(double(targetW) / newAr)));
        }
    } else {
        // Keep approximate surface area when orientation flips dynamically
        const double area = double(qMax(1, targetW)) * double(qMax(1, targetH));
        targetW = qMax(200, int(std::round(std::sqrt(area * newAr))));
        targetH = qMax(200, int(std::round(double(targetW) / newAr)));
    }

    if (targetW > avail.width() - 32) {
        targetW = avail.width() - 32;
        targetH = qMax(180, int(std::round(double(targetW) / newAr)));
    }
    if (targetH > avail.height() - 32) {
        targetH = avail.height() - 32;
        targetW = qMax(180, int(std::round(double(targetH) * newAr)));
    }

    resize(targetW, targetH);
    if (forceResize) {
        move(avail.right() - targetW - 28, avail.bottom() - targetH - 48);
    }
    positionOverlay();
}

void DetachedPreviewWindow::positionOverlay()
{
    if (!m_overlayBar) {
        return;
    }
    m_overlayBar->adjustSize();
    const int x = qMax(8, (width() - m_overlayBar->width()) / 2);
    m_overlayBar->move(x, 8);
    m_overlayBar->raise();
}

void DetachedPreviewWindow::updateOverlayVisibility()
{
    if (!m_overlayBar) {
        return;
    }
    const bool inside = rect().contains(mapFromGlobal(QCursor::pos()));
    if (inside) {
        positionOverlay();
        m_overlayBar->show();
        m_overlayBar->raise();
    } else if (!m_draggingWindow) {
        m_overlayBar->hide();
    }
}

bool DetachedPreviewWindow::eventFilter(QObject *watched, QEvent *event)
{
    if (watched == m_dragHandle) {
        if (event->type() == QEvent::MouseButtonPress) {
            auto *me = static_cast<QMouseEvent *>(event);
            if (me->button() == Qt::LeftButton) {
                m_draggingWindow = true;
                m_dragOffset = me->globalPosition().toPoint() - frameGeometry().topLeft();
                return true;
            }
        } else if (event->type() == QEvent::MouseMove && m_draggingWindow) {
            auto *me = static_cast<QMouseEvent *>(event);
            move(me->globalPosition().toPoint() - m_dragOffset);
            return true;
        } else if (event->type() == QEvent::MouseButtonRelease && m_draggingWindow) {
            m_draggingWindow = false;
            return true;
        }
    } else if (watched == m_video) {
        if (event->type() == QEvent::Enter || event->type() == QEvent::MouseMove) {
            updateOverlayVisibility();
        } else if (event->type() == QEvent::Leave) {
            updateOverlayVisibility();
        }
    }
    return QWidget::eventFilter(watched, event);
}

void DetachedPreviewWindow::enterEvent(QEnterEvent *event)
{
    QWidget::enterEvent(event);
    updateOverlayVisibility();
}

void DetachedPreviewWindow::leaveEvent(QEvent *event)
{
    QWidget::leaveEvent(event);
    updateOverlayVisibility();
}

void DetachedPreviewWindow::resizeEvent(QResizeEvent *event)
{
    QWidget::resizeEvent(event);
    positionOverlay();
}

void DetachedPreviewWindow::mousePressEvent(QMouseEvent *event)
{
    if (event->button() == Qt::LeftButton) {
        m_draggingWindow = true;
        m_dragOffset = event->globalPosition().toPoint() - frameGeometry().topLeft();
    }
    QWidget::mousePressEvent(event);
}

void DetachedPreviewWindow::mouseMoveEvent(QMouseEvent *event)
{
    if (m_draggingWindow) {
        move(event->globalPosition().toPoint() - m_dragOffset);
    }
    QWidget::mouseMoveEvent(event);
}

void DetachedPreviewWindow::mouseReleaseEvent(QMouseEvent *event)
{
    m_draggingWindow = false;
    QWidget::mouseReleaseEvent(event);
}

void DetachedPreviewWindow::closeEvent(QCloseEvent *event)
{
    event->ignore();
    emit reattachRequested();
}

#ifdef _WIN32
bool DetachedPreviewWindow::nativeEvent(const QByteArray &eventType, void *message, qintptr *result)
{
    MSG *msg = static_cast<MSG *>(message);
    if (!msg) {
        return QWidget::nativeEvent(eventType, message, result);
    }

    if (msg->message == WM_NCHITTEST) {
        const POINT ptScreen{GET_X_LPARAM(msg->lParam), GET_Y_LPARAM(msg->lParam)};
        RECT wr{};
        if (GetWindowRect(reinterpret_cast<HWND>(winId()), &wr)) {
            const qreal dpr = qMax<qreal>(1.0, devicePixelRatioF());
            const int border = qMax(6, int(std::round(8.0 * dpr)));
            const QPoint localLogical(
                int(std::round(double(ptScreen.x - wr.left) / dpr)),
                int(std::round(double(ptScreen.y - wr.top) / dpr)));

            // Keep overlay control bar fully clickable without edge-resize interference
            if (m_overlayBar && m_overlayBar->isVisible() && m_overlayBar->geometry().contains(localLogical)) {
                *result = HTCLIENT;
                return true;
            }

            const bool onLeft = ptScreen.x <= wr.left + border;
            const bool onRight = ptScreen.x >= wr.right - border;
            const bool onTop = ptScreen.y <= wr.top + border;
            const bool onBottom = ptScreen.y >= wr.bottom - border;

            if (onTop && onLeft) { *result = HTTOPLEFT; return true; }
            if (onTop && onRight) { *result = HTTOPRIGHT; return true; }
            if (onBottom && onLeft) { *result = HTBOTTOMLEFT; return true; }
            if (onBottom && onRight) { *result = HTBOTTOMRIGHT; return true; }
            if (onLeft) { *result = HTLEFT; return true; }
            if (onRight) { *result = HTRIGHT; return true; }
            if (onTop) { *result = HTTOP; return true; }
            if (onBottom) { *result = HTBOTTOM; return true; }
        }
        *result = HTCLIENT;
        return true;
    } else if (msg->message == WM_SIZING) {
        auto *r = reinterpret_cast<RECT *>(msg->lParam);
        const double ar = targetAspectRatio();
        const int minShort = 200;
        const int minW = ar >= 1.0 ? int(std::round(minShort * ar)) : minShort;
        const int minH = ar >= 1.0 ? minShort : int(std::round(minShort / ar));

        int w = qMax(minW, int(r->right - r->left));
        int h = qMax(minH, int(r->bottom - r->top));

        switch (msg->wParam) {
        case WMSZ_LEFT:
        case WMSZ_RIGHT:
            h = qMax(minH, int(std::round(double(w) / ar)));
            r->bottom = r->top + h;
            break;
        case WMSZ_TOP:
        case WMSZ_BOTTOM:
            w = qMax(minW, int(std::round(double(h) * ar)));
            r->right = r->left + w;
            break;
        case WMSZ_TOPLEFT:
            h = qMax(minH, int(std::round(double(w) / ar)));
            r->top = r->bottom - h;
            r->left = r->right - w;
            break;
        case WMSZ_TOPRIGHT:
            h = qMax(minH, int(std::round(double(w) / ar)));
            r->top = r->bottom - h;
            r->right = r->left + w;
            break;
        case WMSZ_BOTTOMLEFT:
            h = qMax(minH, int(std::round(double(w) / ar)));
            r->bottom = r->top + h;
            r->left = r->right - w;
            break;
        case WMSZ_BOTTOMRIGHT:
        default:
            h = qMax(minH, int(std::round(double(w) / ar)));
            r->bottom = r->top + h;
            r->right = r->left + w;
            break;
        }
        *result = TRUE;
        return true;
    }

    return QWidget::nativeEvent(eventType, message, result);
}
#endif

// ---------------------------------------------------------------------------
// VideoDisplayWidget
// ---------------------------------------------------------------------------

VideoDisplayWidget::VideoDisplayWidget(QWidget *parent)
    : QWidget(parent)
    , m_label(new QLabel(this))
{
    setFocusPolicy(Qt::StrongFocus);
    m_label->setAlignment(Qt::AlignCenter);
    m_label->setWordWrap(true);
    m_label->setMinimumSize(180, 180);
    m_label->setSizePolicy(QSizePolicy::Expanding, QSizePolicy::Expanding);
    m_label->setScaledContents(false);
    applySurfaceStyle();
    showPlaceholder();
    m_label->setAttribute(Qt::WA_TransparentForMouseEvents, true);
    setMouseTracking(true);

    auto *layout = new QVBoxLayout(this);
    layout->setContentsMargins(0, 0, 0, 0);
    layout->addWidget(m_label);
}

VideoDisplayWidget::~VideoDisplayWidget()
{
    if (m_detachedWindow) {
        m_detachedWindow->deleteLater();
        m_detachedWindow = nullptr;
    }
}

void VideoDisplayWidget::applySurfaceStyle()
{
    setCursor(Qt::ArrowCursor);
    if (m_detachedActive) {
        m_label->setStyleSheet(QStringLiteral(
            "background-color: #09090b; border: none; border-radius: 0px; color: #a1a1aa;"));
    } else if (m_fullscreenActive) {
        m_label->setStyleSheet(QStringLiteral(
            "background-color: #09090b; border: none; border-radius: 0px; color: #a1a1aa;"));
    } else {
        m_label->setStyleSheet(QStringLiteral(
            "background-color: #09090b; border: 1px solid #27272a; border-radius: 10px; color: #a1a1aa;"));
    }
}

QSize VideoDisplayWidget::effectiveStreamSize() const
{
    if (!m_frame.isNull()) {
        return m_frame.size();
    }
    if (m_streamSize.isValid() && m_streamSize.width() > 0 && m_streamSize.height() > 0) {
        return m_streamSize;
    }
    return QSize(1920, 1080);
}

QRect VideoDisplayWidget::videoContentRect() const
{
    const QSize area = m_label->size();
    if (area.width() < 1 || area.height() < 1) {
        return QRect(0, 0, qMax(1, width()), qMax(1, height()));
    }
    if (m_detachedActive) {
        // Detached window itself is aspect-locked, so video fills 100% with zero black space
        return QRect(0, 0, area.width(), area.height());
    }
    if (m_frame.isNull()) {
        return QRect(0, 0, area.width(), area.height());
    }

    const QSize scaled = m_frame.size().scaled(area, Qt::KeepAspectRatio);
    const int x = (area.width() - scaled.width()) / 2;
    const int y = (area.height() - scaled.height()) / 2;
    return QRect(x, y, scaled.width(), scaled.height());
}

bool VideoDisplayWidget::mapPointerToNormalized(int x, int y, uint16_t *outX, uint16_t *outY) const
{
    const QRect content = videoContentRect();
    if (content.width() < 2 || content.height() < 2) {
        return false;
    }

    const int cx = qBound(content.left(), x, content.right());
    const int cy = qBound(content.top(), y, content.bottom());
    const int localX = cx - content.left();
    const int localY = cy - content.top();
    const int w = qMax(1, content.width() - 1);
    const int h = qMax(1, content.height() - 1);

    *outX = uint16_t(qBound(0, int(double(localX) / double(w) * 65535.0), 65535));
    *outY = uint16_t(qBound(0, int(double(localY) / double(h) * 65535.0), 65535));
    return true;
}

void VideoDisplayWidget::setFrame(const QImage &frame)
{
    if (frame.isNull()) {
        return;
    }
    m_frame = frame;
    m_label->setText(QString());

    if (m_detachedActive && m_detachedWindow) {
        m_detachedWindow->updateAspectForStreamSize(frame.size(), false);
    }

    QSize target = m_label->size();
    if (target.width() < 16 || target.height() < 16) {
        target = size();
    }
    if (target.width() < 16 || target.height() < 16) {
        target = QSize(640, 360);
    }

    QPixmap pix = QPixmap::fromImage(m_frame);
    if (pix.isNull()) {
        return;
    }
    const Qt::AspectRatioMode aspectMode = m_detachedActive ? Qt::IgnoreAspectRatio : Qt::KeepAspectRatio;
    m_label->setPixmap(pix.scaled(target, aspectMode, Qt::SmoothTransformation));
}

void VideoDisplayWidget::clearFrame()
{
    m_frame = QImage();
    m_label->clear();
    showPlaceholder();
}

void VideoDisplayWidget::setPreviewMode(PreviewMode mode)
{
    m_previewMode = mode;
}

void VideoDisplayWidget::showPlaceholder()
{
    if (m_previewMode == PreviewMode::HostLocal) {
        m_label->setText(tr("Your screen preview will appear here"));
    } else if (m_previewMode == PreviewMode::SharingPaused) {
        m_label->setText(tr("Screen sharing paused or mobile device locked\nWaiting for host to unlock or resume…"));
    } else if (m_previewMode == PreviewMode::HostSharingPaused) {
        m_label->setText(tr("Screen sharing paused — press Start screen sharing to resume"));
    } else if (m_previewMode == PreviewMode::HostDeparted) {
        m_label->setText(tr("Host left the room.\nLeave and rejoin the same room code to become the new host."));
    } else {
        m_label->setText(tr("Remote screen will appear here"));
    }
}

void VideoDisplayWidget::setStreamSize(const QSize &size)
{
    if (size.isValid()) {
        m_streamSize = size;
        if (m_detachedActive && m_detachedWindow && m_frame.isNull()) {
            m_detachedWindow->updateAspectForStreamSize(size, false);
        }
    }
}

void VideoDisplayWidget::setRemoteControlEnabled(bool enabled)
{
    m_controlEnabled = enabled;
    if (enabled) {
        setFocus();
    }
}

void VideoDisplayWidget::toggleFullscreen()
{
    if (m_fullscreenActive) {
        exitFullscreenIfActive();
        return;
    }
    if (m_detachedActive) {
        exitDetachedIfActive();
    }

    m_parentBeforeModal = parentWidget();
    m_layoutBeforeModal = nullptr;
    m_layoutIndexBefore = -1;
    m_layoutStretchBefore = 1;
    if (m_parentBeforeModal) {
        m_layoutBeforeModal = qobject_cast<QBoxLayout *>(m_parentBeforeModal->layout());
        if (m_layoutBeforeModal) {
            m_layoutIndexBefore = m_layoutBeforeModal->indexOf(this);
            if (m_layoutIndexBefore >= 0) {
                m_layoutStretchBefore = m_layoutBeforeModal->stretch(m_layoutIndexBefore);
            }
        }
    }

    setParent(nullptr);
    setWindowFlag(Qt::Window, true);
    setWindowTitle(tr("Darpan — remote view"));
    m_fullscreenActive = true;
    applySurfaceStyle();
    showFullScreen();
    setFocus();

    emit fullscreenChanged(true);
}

void VideoDisplayWidget::exitFullscreenIfActive()
{
    if (!m_fullscreenActive) {
        return;
    }

    hide();
    setWindowFlag(Qt::Window, false);
    if (m_parentBeforeModal) {
        setParent(m_parentBeforeModal);
        if (m_layoutBeforeModal && m_layoutIndexBefore >= 0) {
            m_layoutBeforeModal->insertWidget(m_layoutIndexBefore, this, m_layoutStretchBefore);
        } else if (m_layoutBeforeModal) {
            m_layoutBeforeModal->addWidget(this, m_layoutStretchBefore);
        }
    }

    m_fullscreenActive = false;
    m_parentBeforeModal = nullptr;
    m_layoutBeforeModal = nullptr;
    m_layoutIndexBefore = -1;
    applySurfaceStyle();
    show();
    emit fullscreenChanged(false);

    if (!m_frame.isNull()) {
        setFrame(m_frame);
    }
}

void VideoDisplayWidget::toggleDetached()
{
    if (m_detachedActive) {
        exitDetachedIfActive();
        return;
    }
    if (m_fullscreenActive) {
        exitFullscreenIfActive();
    }

    m_parentBeforeModal = parentWidget();
    m_layoutBeforeModal = nullptr;
    m_layoutIndexBefore = -1;
    m_layoutStretchBefore = 1;
    if (m_parentBeforeModal) {
        m_layoutBeforeModal = qobject_cast<QBoxLayout *>(m_parentBeforeModal->layout());
        if (m_layoutBeforeModal) {
            m_layoutIndexBefore = m_layoutBeforeModal->indexOf(this);
            if (m_layoutIndexBefore >= 0) {
                m_layoutStretchBefore = m_layoutBeforeModal->stretch(m_layoutIndexBefore);
            }
        }
    }

    m_detachedActive = true;
    applySurfaceStyle();

    if (!m_detachedWindow) {
        m_detachedWindow = new DetachedPreviewWindow(this);
        connect(m_detachedWindow, &DetachedPreviewWindow::reattachRequested, this,
                &VideoDisplayWidget::exitDetachedIfActive);
    } else if (auto *lay = qobject_cast<QVBoxLayout *>(m_detachedWindow->layout())) {
        lay->addWidget(this);
    }

    m_detachedWindow->setPinnedOnTop(true);
    m_detachedWindow->updateAspectForStreamSize(effectiveStreamSize(), true);
    m_detachedWindow->show();
    m_detachedWindow->raise();
    show();
    setFocus();

    emit detachedChanged(true);
    if (!m_frame.isNull()) {
        setFrame(m_frame);
    }
}

void VideoDisplayWidget::exitDetachedIfActive()
{
    if (!m_detachedActive) {
        return;
    }

    if (m_detachedWindow) {
        m_detachedWindow->hide();
        if (auto *lay = m_detachedWindow->layout()) {
            lay->removeWidget(this);
        }
    }

    m_detachedActive = false;
    if (m_parentBeforeModal) {
        setParent(m_parentBeforeModal);
        if (m_layoutBeforeModal && m_layoutIndexBefore >= 0) {
            m_layoutBeforeModal->insertWidget(m_layoutIndexBefore, this, m_layoutStretchBefore);
        } else if (m_layoutBeforeModal) {
            m_layoutBeforeModal->addWidget(this, m_layoutStretchBefore);
        }
    }

    m_parentBeforeModal = nullptr;
    m_layoutBeforeModal = nullptr;
    m_layoutIndexBefore = -1;
    applySurfaceStyle();
    show();
    emit detachedChanged(false);

    if (!m_frame.isNull()) {
        setFrame(m_frame);
    }
}

void VideoDisplayWidget::resizeEvent(QResizeEvent *event)
{
    QWidget::resizeEvent(event);
    if (!m_frame.isNull()) {
        setFrame(m_frame);
    }
}

void VideoDisplayWidget::mouseMoveEvent(QMouseEvent *event)
{
    if (m_controlEnabled) {
        uint16_t nx = 0;
        uint16_t ny = 0;
        const QPoint p = m_label->mapFrom(this, event->position().toPoint());
        if (mapPointerToNormalized(p.x(), p.y(), &nx, &ny)) {
            emit mouseMoveNormalized(nx, ny);
        }
        event->accept();
        return;
    }
    QWidget::mouseMoveEvent(event);
}

void VideoDisplayWidget::mousePressEvent(QMouseEvent *event)
{
    if (m_controlEnabled) {
        setFocus(Qt::MouseFocusReason);
        const uint8_t btn = event->button() == Qt::RightButton  ? 1
                              : event->button() == Qt::MiddleButton ? 2
                                                                    : 0;
        uint16_t nx = 0;
        uint16_t ny = 0;
        const QPoint p = m_label->mapFrom(this, event->position().toPoint());
        if (mapPointerToNormalized(p.x(), p.y(), &nx, &ny)) {
            emit mouseButtonNormalized(btn, true, nx, ny);
        }
        event->accept();
        return;
    }
    QWidget::mousePressEvent(event);
}

void VideoDisplayWidget::mouseReleaseEvent(QMouseEvent *event)
{
    if (m_controlEnabled) {
        const uint8_t btn = event->button() == Qt::RightButton  ? 1
                              : event->button() == Qt::MiddleButton ? 2
                                                                    : 0;
        uint16_t nx = 0;
        uint16_t ny = 0;
        const QPoint p = m_label->mapFrom(this, event->position().toPoint());
        if (mapPointerToNormalized(p.x(), p.y(), &nx, &ny)) {
            emit mouseButtonNormalized(btn, false, nx, ny);
        }
        event->accept();
        return;
    }
    QWidget::mouseReleaseEvent(event);
}

void VideoDisplayWidget::wheelEvent(QWheelEvent *event)
{
    if (m_controlEnabled) {
        uint16_t nx = 0;
        uint16_t ny = 0;
        const QPoint p = m_label->mapFrom(this, event->position().toPoint());
        if (mapPointerToNormalized(p.x(), p.y(), &nx, &ny)) {
            emit wheelNormalized(int16_t(event->angleDelta().y() / 8), nx, ny);
        }
    }
    QWidget::wheelEvent(event);
}

bool VideoDisplayWidget::focusNextPrevChild(bool next)
{
    if (m_controlEnabled) {
        return false;
    }
    return QWidget::focusNextPrevChild(next);
}

void VideoDisplayWidget::keyPressEvent(QKeyEvent *event)
{
    if (event->key() == Qt::Key_Escape && m_fullscreenActive) {
        exitFullscreenIfActive();
        event->accept();
        return;
    }
    if (m_controlEnabled) {
        const quint32 vk = event->nativeVirtualKey();
        const QString txt = event->text();
        // Send kKeyText for non-ASCII / IME characters without a standard VK mapping
        if ((vk == 0 || vk == 0xE7) && !txt.isEmpty()) {
            emit textInput(txt);
        } else {
            emit keyEvent(uint16_t(vk), true, event->nativeScanCode() > 0);
        }
        event->accept();
        return;
    }
    QWidget::keyPressEvent(event);
}

void VideoDisplayWidget::keyReleaseEvent(QKeyEvent *event)
{
    if (m_controlEnabled) {
        const quint32 vk = event->nativeVirtualKey();
        if (vk != 0 && vk != 0xE7) {
            emit keyEvent(uint16_t(vk), false, event->nativeScanCode() > 0);
        }
        event->accept();
        return;
    }
    QWidget::keyReleaseEvent(event);
}
