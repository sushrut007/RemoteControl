#include "ClipboardSyncManager.h"

#include "ControlProtocol.h"

#include <QBuffer>
#include <QClipboard>
#include <QGuiApplication>
#include <QImage>
#include <QMimeData>
#include <QTimer>
#include <QVariant>

namespace darpan::webrtc {

namespace {

constexpr uint8_t kClipboardInline = 0x40;
constexpr uint8_t kClipboardChunk = 0x41;
constexpr uint8_t kClipboardComplete = 0x42;

constexpr uint8_t kKindText = 0;
constexpr uint8_t kKindImage = 1;

constexpr int kInlineThresholdBytes = 48 * 1024;
constexpr int kChunkSizeBytes = 32 * 1024;
constexpr int kMaxClipboardBytes = 8 * 1024 * 1024;

QByteArray packHeader(uint8_t type)
{
    QByteArray b;
    b.append(char(protocol::kVersion));
    b.append(char(type));
    return b;
}

void appendU32(QByteArray &b, uint32_t v)
{
    b.append(char(v & 0xff));
    b.append(char((v >> 8) & 0xff));
    b.append(char((v >> 16) & 0xff));
    b.append(char((v >> 24) & 0xff));
}

void appendU64(QByteArray &b, quint64 v)
{
    for (int i = 0; i < 8; ++i) {
        b.append(char((v >> (8 * i)) & 0xff));
    }
}

uint32_t readU32(const QByteArray &b, int o)
{
    return uint32_t(uint8_t(b[o])) | (uint32_t(uint8_t(b[o + 1])) << 8)
           | (uint32_t(uint8_t(b[o + 2])) << 16) | (uint32_t(uint8_t(b[o + 3])) << 24);
}

quint64 readU64(const QByteArray &b, int o)
{
    quint64 v = 0;
    for (int i = 0; i < 8; ++i) {
        v |= quint64(uint8_t(b[o + i])) << (8 * i);
    }
    return v;
}

} // namespace

struct ClipboardSyncManager::IncomingClip
{
    uint32_t id = 0;
    uint8_t kind = kKindText;
    quint64 totalSize = 0;
    QByteArray buffer;
    QCryptographicHash hasher{QCryptographicHash::Sha256};
};

ClipboardSyncManager::ClipboardSyncManager(QObject *parent)
    : QObject(parent)
{
    if (QClipboard *cb = QGuiApplication::clipboard()) {
        connect(cb, &QClipboard::dataChanged, this, &ClipboardSyncManager::onSystemClipboardChanged);
    }
}

ClipboardSyncManager::~ClipboardSyncManager()
{
    qDeleteAll(m_outgoing);
    qDeleteAll(m_incoming);
    m_outgoing.clear();
    m_incoming.clear();
}

void ClipboardSyncManager::setSendBinary(std::function<void(const QByteArray &)> sender)
{
    m_send = std::move(sender);
}

void ClipboardSyncManager::setEnabled(bool enabled)
{
    m_enabled = enabled;
}

void ClipboardSyncManager::setChannelReady(bool ready)
{
    m_channelReady = ready;
    if (!ready) {
        qDeleteAll(m_outgoing);
        qDeleteAll(m_incoming);
        m_outgoing.clear();
        m_incoming.clear();
    }
}

void ClipboardSyncManager::onSystemClipboardChanged()
{
    if (!m_enabled || !m_channelReady || !m_send) {
        return;
    }
    QClipboard *cb = QGuiApplication::clipboard();
    if (!cb) {
        return;
    }
    const QMimeData *mime = cb->mimeData(QClipboard::Clipboard);
    if (!mime) {
        return;
    }

    if (mime->hasImage()) {
        const QImage img = qvariant_cast<QImage>(mime->imageData());
        if (!img.isNull()) {
            pushImage(img);
            return;
        }
    }
    if (mime->hasText()) {
        const QString text = mime->text();
        if (!text.isEmpty()) {
            pushText(text);
        }
    }
}

void ClipboardSyncManager::pushText(const QString &text)
{
    if (!m_enabled || !m_channelReady || !m_send || text.isEmpty()) {
        return;
    }
    QByteArray utf8 = text.toUtf8();
    if (utf8.size() > kMaxClipboardBytes) {
        utf8.truncate(kMaxClipboardBytes);
    }
    sendClipboardPayload(kKindText, utf8);
}

void ClipboardSyncManager::pushImage(const QImage &image)
{
    if (!m_enabled || !m_channelReady || !m_send || image.isNull()) {
        return;
    }
    QImage img = image;
    QByteArray encoded;
    {
        QBuffer buf(&encoded);
        buf.open(QIODevice::WriteOnly);
        img.save(&buf, "PNG");
    }
    while (encoded.size() > kMaxClipboardBytes && img.width() > 320 && img.height() > 320) {
        img = img.scaled(img.width() * 3 / 4, img.height() * 3 / 4, Qt::KeepAspectRatio,
                         Qt::SmoothTransformation);
        encoded.clear();
        QBuffer buf(&encoded);
        buf.open(QIODevice::WriteOnly);
        img.save(&buf, "PNG");
    }
    if (encoded.isEmpty() || encoded.size() > kMaxClipboardBytes) {
        return;
    }
    sendClipboardPayload(kKindImage, encoded);
}

void ClipboardSyncManager::sendClipboardPayload(uint8_t kind, const QByteArray &bytes)
{
    const QByteArray sha = QCryptographicHash::hash(bytes, QCryptographicHash::Sha256);
    if (sha == m_lastRemoteSha || sha == m_lastLocalSha) {
        return;
    }
    m_lastLocalSha = sha;

    const uint32_t clipId = m_nextClipId++;
    if (bytes.size() <= kInlineThresholdBytes) {
        // Instant single-packet clipboard sync: [0x01, 0x40, kind: u8, id: u32, len: u32, bytes]
        QByteArray msg = packHeader(kClipboardInline);
        msg.append(char(kind));
        appendU32(msg, clipId);
        appendU32(msg, uint32_t(bytes.size()));
        msg.append(bytes);
        m_send(msg);
        return;
    }

    // Large text or image: stream in background over darpan.files without FileTransfer history
    auto *out = new OutgoingClip;
    out->id = clipId;
    out->kind = kind;
    out->data = bytes;
    out->sha256 = sha;
    out->offset = 0;
    m_outgoing.insert(clipId, out);
    pumpOutgoingChunk(clipId);
}

void ClipboardSyncManager::pumpOutgoingChunk(uint32_t clipId)
{
    OutgoingClip *out = m_outgoing.value(clipId, nullptr);
    if (!out || !m_send || !m_channelReady) {
        delete m_outgoing.take(clipId);
        return;
    }

    if (out->offset >= out->data.size()) {
        // Complete: [0x01, 0x42, kind: u8, id: u32, total: u64, sha256: 32]
        QByteArray done = packHeader(kClipboardComplete);
        done.append(char(out->kind));
        appendU32(done, out->id);
        appendU64(done, quint64(out->data.size()));
        done.append(out->sha256);
        m_send(done);
        delete m_outgoing.take(clipId);
        return;
    }

    const int remaining = out->data.size() - out->offset;
    const int chunkLen = qMin(kChunkSizeBytes, remaining);
    const QByteArray slice = out->data.mid(out->offset, chunkLen);

    // Chunk: [0x01, 0x41, kind: u8, id: u32, total: u64, offset: u64, len: u32, data]
    QByteArray msg = packHeader(kClipboardChunk);
    msg.append(char(out->kind));
    appendU32(msg, out->id);
    appendU64(msg, quint64(out->data.size()));
    appendU64(msg, quint64(out->offset));
    appendU32(msg, uint32_t(chunkLen));
    msg.append(slice);
    m_send(msg);

    out->offset += chunkLen;
    QTimer::singleShot(1, this, [this, clipId]() { pumpOutgoingChunk(clipId); });
}

void ClipboardSyncManager::handleBinary(const QByteArray &payload)
{
    if (!m_enabled || payload.size() < 2 || uint8_t(payload[0]) != protocol::kVersion) {
        return;
    }
    const uint8_t type = uint8_t(payload[1]);
    const QByteArray body = payload.mid(2);

    if (type == kClipboardInline && body.size() >= 9) {
        const uint8_t kind = uint8_t(body[0]);
        const uint32_t len = readU32(body, 5);
        if (body.size() < 9 + int(len) || int(len) > kMaxClipboardBytes) {
            return;
        }
        applyRemoteClipboard(kind, body.mid(9, int(len)));
        return;
    }

    if (type == kClipboardChunk && body.size() >= 25) {
        const uint8_t kind = uint8_t(body[0]);
        const uint32_t clipId = readU32(body, 1);
        const quint64 total = readU64(body, 5);
        const quint64 offset = readU64(body, 13);
        const uint32_t len = readU32(body, 21);
        if (total > quint64(kMaxClipboardBytes) || body.size() < 25 + int(len)) {
            return;
        }

        IncomingClip *inc = m_incoming.value(clipId, nullptr);
        if (!inc) {
            inc = new IncomingClip;
            inc->id = clipId;
            inc->kind = kind;
            inc->totalSize = total;
            inc->buffer.reserve(int(total));
            m_incoming.insert(clipId, inc);
        }
        const QByteArray chunk = body.mid(25, int(len));
        if (offset == quint64(inc->buffer.size())) {
            inc->buffer.append(chunk);
            inc->hasher.addData(chunk);
        }
        return;
    }

    if (type == kClipboardComplete && body.size() >= 45) {
        const uint8_t kind = uint8_t(body[0]);
        const uint32_t clipId = readU32(body, 1);
        const quint64 total = readU64(body, 5);
        const QByteArray expectedSha = body.mid(13, 32);
        IncomingClip *inc = m_incoming.take(clipId);
        if (!inc) {
            return;
        }
        const QByteArray actualSha = inc->hasher.result();
        const bool ok = quint64(inc->buffer.size()) == total && actualSha == expectedSha;
        const QByteArray assembled = inc->buffer;
        delete inc;
        if (ok) {
            applyRemoteClipboard(kind, assembled);
        }
    }
}

void ClipboardSyncManager::applyRemoteClipboard(uint8_t kind, const QByteArray &bytes)
{
    if (bytes.isEmpty()) {
        return;
    }
    const QByteArray sha = QCryptographicHash::hash(bytes, QCryptographicHash::Sha256);
    if (sha == m_lastRemoteSha) {
        return;
    }
    m_lastRemoteSha = sha;
    m_lastLocalSha = sha;

    QClipboard *cb = QGuiApplication::clipboard();
    if (!cb) {
        return;
    }

    if (kind == kKindText) {
        cb->setText(QString::fromUtf8(bytes), QClipboard::Clipboard);
        emit clipboardSyncedFromPeer(false, bytes.size());
    } else if (kind == kKindImage) {
        QImage img;
        if (img.loadFromData(bytes)) {
            cb->setImage(img, QClipboard::Clipboard);
            emit clipboardSyncedFromPeer(true, bytes.size());
        }
    }
}

} // namespace darpan::webrtc
