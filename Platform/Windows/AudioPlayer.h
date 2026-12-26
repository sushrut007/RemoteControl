#pragma once

#include <QByteArray>
#include <QMutex>
#include <cstdint>
#include <memory>
#include <vector>

namespace darpan::platform {

/**
 * Low-latency Windows PCM audio player backed by WinMM waveOut.
 * Plays incoming "DPA1" 16-bit PCM frames streamed from the remote host.
 */
class AudioPlayer
{
public:
    AudioPlayer();
    ~AudioPlayer();

    void pushPcm16(int sampleRate, int channels, uint32_t seq, const char *pcmData, int byteLen);
    void stop();

    void setMuted(bool muted);
    bool isMuted() const;

    void setVolume(float volume);
    float volume() const;

private:
    struct Impl;
    std::unique_ptr<Impl> m_impl;
};

} // namespace darpan::platform
