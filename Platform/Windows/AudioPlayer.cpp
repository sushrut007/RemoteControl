#include "AudioPlayer.h"

#ifdef _WIN32
#include <windows.h>
#include <mmsystem.h>
#endif

#include <algorithm>
#include <array>
#include <cstring>

namespace darpan::platform {

namespace {

constexpr int kSlotCount = 16;
constexpr int kMaxInFlight = 8;

struct WaveSlot
{
#ifdef _WIN32
    WAVEHDR header{};
#endif
    QByteArray storage;
    bool inUse = false;
};

} // namespace

struct AudioPlayer::Impl
{
    mutable QMutex mutex;
#ifdef _WIN32
    HWAVEOUT hWaveOut = nullptr;
#endif
    std::array<WaveSlot, kSlotCount> waveSlots;
    int sampleRate = 0;
    int channels = 0;
    bool muted = false;
    float volume = 1.0f;
    bool hasSeq = false;
    uint32_t lastSeq = 0;
    int nextSlot = 0;

    bool ensureOpenedLocked(int reqRate, int reqChannels);
    void closeLocked();
    void reclaimCompletedLocked();
};

bool AudioPlayer::Impl::ensureOpenedLocked(int reqRate, int reqChannels)
{
#ifdef _WIN32
    if (reqRate < 8000 || reqRate > 96000 || (reqChannels != 1 && reqChannels != 2)) {
        return false;
    }
    if (hWaveOut && sampleRate == reqRate && channels == reqChannels) {
        return true;
    }
    closeLocked();

    WAVEFORMATEX wfx{};
    wfx.wFormatTag = WAVE_FORMAT_PCM;
    wfx.nChannels = static_cast<WORD>(reqChannels);
    wfx.nSamplesPerSec = static_cast<DWORD>(reqRate);
    wfx.wBitsPerSample = 16;
    wfx.nBlockAlign = static_cast<WORD>(reqChannels * 2);
    wfx.nAvgBytesPerSec = static_cast<DWORD>(reqRate) * wfx.nBlockAlign;

    const MMRESULT res = waveOutOpen(&hWaveOut, WAVE_MAPPER, &wfx, 0, 0, CALLBACK_NULL);
    if (res != MMSYSERR_NOERROR) {
        hWaveOut = nullptr;
        return false;
    }
    sampleRate = reqRate;
    channels = reqChannels;
    return true;
#else
    Q_UNUSED(reqRate);
    Q_UNUSED(reqChannels);
    return false;
#endif
}

void AudioPlayer::Impl::reclaimCompletedLocked()
{
#ifdef _WIN32
    if (!hWaveOut) {
        return;
    }
    for (WaveSlot &slot : waveSlots) {
        if (slot.inUse && (slot.header.dwFlags & WHDR_DONE)) {
            waveOutUnprepareHeader(hWaveOut, &slot.header, sizeof(WAVEHDR));
            std::memset(&slot.header, 0, sizeof(WAVEHDR));
            slot.inUse = false;
        }
    }
#endif
}

void AudioPlayer::Impl::closeLocked()
{
#ifdef _WIN32
    if (!hWaveOut) {
        return;
    }
    waveOutReset(hWaveOut);
    for (WaveSlot &slot : waveSlots) {
        if (slot.inUse || (slot.header.dwFlags & WHDR_PREPARED)) {
            waveOutUnprepareHeader(hWaveOut, &slot.header, sizeof(WAVEHDR));
        }
        std::memset(&slot.header, 0, sizeof(WAVEHDR));
        slot.storage.clear();
        slot.inUse = false;
    }
    waveOutClose(hWaveOut);
    hWaveOut = nullptr;
#endif
    sampleRate = 0;
    channels = 0;
    hasSeq = false;
    lastSeq = 0;
}

AudioPlayer::AudioPlayer()
    : m_impl(std::make_unique<Impl>())
{
}

AudioPlayer::~AudioPlayer()
{
    stop();
}

void AudioPlayer::pushPcm16(int sampleRate, int channels, uint32_t seq, const char *pcmData, int byteLen)
{
    if (!pcmData || byteLen <= 1) {
        return;
    }
    const int alignedLen = byteLen & ~1;
    QMutexLocker locker(&m_impl->mutex);

    if (m_impl->hasSeq) {
        const int32_t diff = static_cast<int32_t>(seq - m_impl->lastSeq);
        if (diff <= 0) {
            return;
        }
    }
    m_impl->hasSeq = true;
    m_impl->lastSeq = seq;

    if (m_impl->muted) {
        return;
    }
    if (!m_impl->ensureOpenedLocked(sampleRate, channels)) {
        return;
    }

    m_impl->reclaimCompletedLocked();

    int inFlight = 0;
    for (const WaveSlot &s : m_impl->waveSlots) {
        if (s.inUse) {
            ++inFlight;
        }
    }
    if (inFlight >= kMaxInFlight) {
        // Keep latency bounded during Wi-Fi bursts by flushing stale backlog.
#ifdef _WIN32
        waveOutReset(m_impl->hWaveOut);
        m_impl->reclaimCompletedLocked();
        for (WaveSlot &s : m_impl->waveSlots) {
            if (s.inUse) {
                waveOutUnprepareHeader(m_impl->hWaveOut, &s.header, sizeof(WAVEHDR));
                std::memset(&s.header, 0, sizeof(WAVEHDR));
                s.inUse = false;
            }
        }
#endif
    }

    WaveSlot *chosen = nullptr;
    for (int i = 0; i < kSlotCount; ++i) {
        const int idx = (m_impl->nextSlot + i) % kSlotCount;
        if (!m_impl->waveSlots[idx].inUse) {
            chosen = &m_impl->waveSlots[idx];
            m_impl->nextSlot = (idx + 1) % kSlotCount;
            break;
        }
    }
    if (!chosen) {
        return;
    }

#ifdef _WIN32
    chosen->storage.resize(alignedLen);
    std::memcpy(chosen->storage.data(), pcmData, static_cast<size_t>(alignedLen));

    const float vol = m_impl->volume;
    if (vol < 0.999f || vol > 1.001f) {
        auto *samples = reinterpret_cast<int16_t *>(chosen->storage.data());
        const int sampleCount = alignedLen / 2;
        for (int i = 0; i < sampleCount; ++i) {
            const float scaled = static_cast<float>(samples[i]) * vol;
            samples[i] = static_cast<int16_t>(std::clamp(scaled, -32768.0f, 32767.0f));
        }
    }

    std::memset(&chosen->header, 0, sizeof(WAVEHDR));
    chosen->header.lpData = chosen->storage.data();
    chosen->header.dwBufferLength = static_cast<DWORD>(alignedLen);

    if (waveOutPrepareHeader(m_impl->hWaveOut, &chosen->header, sizeof(WAVEHDR)) != MMSYSERR_NOERROR) {
        return;
    }
    chosen->inUse = true;
    if (waveOutWrite(m_impl->hWaveOut, &chosen->header, sizeof(WAVEHDR)) != MMSYSERR_NOERROR) {
        waveOutUnprepareHeader(m_impl->hWaveOut, &chosen->header, sizeof(WAVEHDR));
        std::memset(&chosen->header, 0, sizeof(WAVEHDR));
        chosen->inUse = false;
    }
#endif
}

void AudioPlayer::stop()
{
    QMutexLocker locker(&m_impl->mutex);
    m_impl->closeLocked();
}

void AudioPlayer::setMuted(bool muted)
{
    QMutexLocker locker(&m_impl->mutex);
    if (m_impl->muted == muted) {
        return;
    }
    m_impl->muted = muted;
#ifdef _WIN32
    if (muted && m_impl->hWaveOut) {
        waveOutReset(m_impl->hWaveOut);
        m_impl->reclaimCompletedLocked();
    }
#endif
}

bool AudioPlayer::isMuted() const
{
    QMutexLocker locker(&m_impl->mutex);
    return m_impl->muted;
}

void AudioPlayer::setVolume(float volume)
{
    QMutexLocker locker(&m_impl->mutex);
    m_impl->volume = std::clamp(volume, 0.0f, 1.5f);
}

float AudioPlayer::volume() const
{
    QMutexLocker locker(&m_impl->mutex);
    return m_impl->volume;
}

} // namespace darpan::platform
