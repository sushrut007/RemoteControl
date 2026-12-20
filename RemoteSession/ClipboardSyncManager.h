#pragma once

#include <QByteArray>
#include <QCryptographicHash>
#include <QHash>
#include <QObject>
#include <functional>

class QImage;

namespace darpan::webrtc {

/**
 * Bidirectional P2P clipboard synchronization over darpan.files using
 * dedicated binary types 0x40..0x42 (never recorded in FileTransferManager history).
 */
class ClipboardSyncManager : public QObject
{
    Q_OBJECT

public:
    explicit ClipboardSyncManager(QObject *parent = nullptr);
    ~ClipboardSyncManager() override;

    void setSendBinary(std::function<void(const QByteArray &)> sender);
    void setEnabled(bool enabled);
    bool isEnabled() const { return m_enabled; }

    void setChannelReady(bool ready);
    void handleBinary(const QByteArray &payload);

    // Exposed for unit testing / manual push
    void pushText(const QString &text);
    void pushImage(const QImage &image);

signals:
    void clipboardSyncedFromPeer(bool isImage, int byteCount);

private slots:
    void onSystemClipboardChanged();

private:
    struct IncomingClip;

    void sendClipboardPayload(uint8_t kind, const QByteArray &bytes);
    void pumpOutgoingChunk(uint32_t clipId);
    void applyRemoteClipboard(uint8_t kind, const QByteArray &bytes);

    struct OutgoingClip
    {
        uint32_t id = 0;
        uint8_t kind = 0;
        QByteArray data;
        QByteArray sha256;
        int offset = 0;
    };

    std::function<void(const QByteArray &)> m_send;
    bool m_enabled = true;
    bool m_channelReady = false;
    uint32_t m_nextClipId = 1;
    QByteArray m_lastLocalSha;
    QByteArray m_lastRemoteSha;
    QHash<uint32_t, OutgoingClip *> m_outgoing;
    QHash<uint32_t, IncomingClip *> m_incoming;
};

} // namespace darpan::webrtc
