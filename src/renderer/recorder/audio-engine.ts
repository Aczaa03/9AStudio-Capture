/**
 * Audio capture and mixing.
 *
 * Two real sources are mixed into one stream:
 *  - System audio via getDisplayMedia({ audio }) — on Windows this is the WASAPI
 *    loopback of the default output device, so it is genuinely the machine's
 *    sound, not a simulated tone.
 *  - Microphone via getUserMedia({ audio }).
 *
 * Both are routed through a WebAudio graph so gain, mute and metering are real
 * controls rather than cosmetic ones. The mixed output is what gets encoded.
 */

export interface AudioEngineOptions {
  mode: 'none' | 'system' | 'mic' | 'both'
  micDeviceId: string | null
  systemDeviceId: string | null
  micGain: number
  systemGain: number
  micMuted: boolean
  systemMuted: boolean
  noiseGate?: boolean
  noiseGateThreshold?: number
  sampleRate: number
}

export interface LevelSnapshot {
  mic: number
  system: number
  mixed: number
}

export class AudioEngine {
  private context: AudioContext | null = null
  private systemStream: MediaStream | null = null
  private micStream: MediaStream | null = null
  private systemSource: MediaStreamAudioSourceNode | null = null
  private micSource: MediaStreamAudioSourceNode | null = null
  private systemGain: GainNode | null = null
  private micGain: GainNode | null = null
  private micGateGain: GainNode | null = null
  private gateTimer: number | null = null
  private destination: MediaStreamAudioDestinationNode | null = null
  private systemAnalyser: AnalyserNode | null = null
  private micAnalyser: AnalyserNode | null = null
  private options: AudioEngineOptions
  private systemBuffer: Float32Array<ArrayBuffer> | null = null
  private micBuffer: Float32Array<ArrayBuffer> | null = null

  constructor(options: AudioEngineOptions) {
    this.options = options
  }

  get mixedStream(): MediaStream | null {
    return this.destination?.stream ?? null
  }

  get sampleRate(): number {
    return this.context?.sampleRate ?? this.options.sampleRate
  }

  get channelCount(): number {
    return 2
  }

  /**
   * Acquire both sources and build the mix graph.
   * Returns a list of human-readable warnings for sources that failed.
   */
  async start(displayStream: MediaStream | null): Promise<string[]> {
    const warnings: string[] = []
    const needsSystem = this.options.mode === 'system' || this.options.mode === 'both'
    const needsMic = this.options.mode === 'mic' || this.options.mode === 'both'

    if (this.options.mode === 'none') return warnings

    this.context = new AudioContext({
      sampleRate: this.options.sampleRate,
      latencyHint: 'interactive',
    })
    if (this.context.state === 'suspended') {
      await this.context.resume()
    }

    this.destination = this.context.createMediaStreamDestination()
    this.destination.channelCount = 2
    this.destination.channelCountMode = 'explicit'

    // --- system audio -----------------------------------------------------
    if (needsSystem) {
      try {
        this.systemStream = await this.acquireSystemAudio(displayStream)
        if (this.systemStream && this.systemStream.getAudioTracks().length > 0) {
          this.systemSource = this.context.createMediaStreamSource(this.systemStream)
          this.systemGain = this.context.createGain()
          this.systemGain.gain.value = this.options.systemMuted ? 0 : this.options.systemGain
          this.systemAnalyser = this.context.createAnalyser()
          this.systemAnalyser.fftSize = 1024
          this.systemAnalyser.smoothingTimeConstant = 0.6

          this.systemSource.connect(this.systemGain)
          this.systemGain.connect(this.systemAnalyser)
          this.systemGain.connect(this.destination)
        } else {
          warnings.push('ไม่พบเสียงระบบ (System Audio) — ตรวจสอบว่าได้เลือกแชร์เสียงระบบไว้')
        }
      } catch (err) {
        console.error('[audio] system audio failed:', err)
        warnings.push('ไม่สามารถจับเสียงระบบได้')
      }
    }

    // --- microphone -------------------------------------------------------
    if (needsMic) {
      try {
        const constraints: MediaStreamConstraints = {
          audio: {
            deviceId: this.options.micDeviceId ? { exact: this.options.micDeviceId } : undefined,
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 2,
            sampleRate: this.options.sampleRate,
          },
          video: false,
        }
        this.micStream = await navigator.mediaDevices.getUserMedia(constraints)
        this.micSource = this.context.createMediaStreamSource(this.micStream)
        this.micGateGain = this.context.createGain()
        this.micGateGain.gain.value = 1
        this.micGain = this.context.createGain()
        this.micGain.gain.value = this.options.micMuted ? 0 : this.options.micGain
        this.micAnalyser = this.context.createAnalyser()
        this.micAnalyser.fftSize = 1024
        this.micAnalyser.smoothingTimeConstant = 0.6

        this.micSource.connect(this.micAnalyser)
        this.micSource.connect(this.micGateGain)
        this.micGateGain.connect(this.micGain)
        this.micGain.connect(this.destination)

        this.startNoiseGateLoop()
      } catch (err) {
        console.error('[audio] microphone failed:', err)
        warnings.push('ไม่สามารถเข้าถึงไมโครโฟนได้')
      }
    }

    if (needsSystem && needsMic && !this.systemSource && !this.micSource) {
      warnings.push('ไม่มีแหล่งเสียงใดพร้อมใช้งาน — วิดีโอจะถูกบันทึกแบบไม่มีเสียง')
    }

    return warnings
  }

  /**
   * System audio comes from the display stream when the user shared it, or from
   * a dedicated getDisplayMedia call with audio-only constraints.
   */
  private async acquireSystemAudio(displayStream: MediaStream | null): Promise<MediaStream | null> {
    if (displayStream && displayStream.getAudioTracks().length > 0) {
      return new MediaStream(displayStream.getAudioTracks())
    }

    // Fall back to a separate loopback request. Chromium on Windows exposes the
    // system loopback as an audio track on a screen share.
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        } as MediaTrackConstraints,
      })
      const audioTracks = stream.getAudioTracks()
      if (audioTracks.length) {
        // Drop the video track — we only wanted the loopback audio.
        for (const track of stream.getVideoTracks()) {
          track.stop()
          stream.removeTrack(track)
        }
        return stream
      }
      for (const track of stream.getTracks()) track.stop()
      return null
    } catch (err) {
      console.error('[audio] loopback request failed:', err)
      return null
    }
  }

  setMicGain(value: number): void {
    this.options.micGain = value
    if (this.micGain && !this.options.micMuted) {
      this.micGain.gain.setTargetAtTime(value, this.context?.currentTime ?? 0, 0.02)
    }
  }

  setSystemGain(value: number): void {
    this.options.systemGain = value
    if (this.systemGain && !this.options.systemMuted) {
      this.systemGain.gain.setTargetAtTime(value, this.context?.currentTime ?? 0, 0.02)
    }
  }

  setMicMuted(muted: boolean): void {
    this.options.micMuted = muted
    if (this.micGain) {
      this.micGain.gain.setTargetAtTime(
        muted ? 0 : this.options.micGain,
        this.context?.currentTime ?? 0,
        0.02,
      )
    }
  }

  setSystemMuted(muted: boolean): void {
    this.options.systemMuted = muted
    if (this.systemGain) {
      this.systemGain.gain.setTargetAtTime(
        muted ? 0 : this.options.systemGain,
        this.context?.currentTime ?? 0,
        0.02,
      )
    }
  }

  /** RMS levels for the UI meters, 0..1. */
  levels(): LevelSnapshot {
    const mic = this.readLevel(this.micAnalyser, 'mic')
    const system = this.readLevel(this.systemAnalyser, 'system')
    const mixed = Math.min(1, Math.sqrt(mic * mic + system * system))
    return { mic, system, mixed }
  }

  private readLevel(analyser: AnalyserNode | null, which: 'mic' | 'system'): number {
    if (!analyser) return 0
    const size = analyser.fftSize
    if (which === 'mic') {
      if (!this.micBuffer || this.micBuffer.length !== size) this.micBuffer = new Float32Array(new ArrayBuffer(size * 4))
      analyser.getFloatTimeDomainData(this.micBuffer)
      return rms(this.micBuffer)
    }
    if (!this.systemBuffer || this.systemBuffer.length !== size) {
      this.systemBuffer = new Float32Array(new ArrayBuffer(size * 4))
    }
    analyser.getFloatTimeDomainData(this.systemBuffer)
    return rms(this.systemBuffer)
  }

  private startNoiseGateLoop(): void {
    if (this.gateTimer !== null) {
      window.clearInterval(this.gateTimer)
      this.gateTimer = null
    }
    let holdUntil = 0
    this.gateTimer = window.setInterval(() => {
      if (!this.micGateGain || !this.micAnalyser || !this.context) return
      if (!this.options.noiseGate) {
        this.micGateGain.gain.setTargetAtTime(1, this.context.currentTime, 0.015)
        return
      }
      const size = this.micAnalyser.fftSize
      if (!this.micBuffer || this.micBuffer.length !== size) {
        this.micBuffer = new Float32Array(new ArrayBuffer(size * 4))
      }
      this.micAnalyser.getFloatTimeDomainData(this.micBuffer)
      let sum = 0
      for (let i = 0; i < this.micBuffer.length; i++) sum += this.micBuffer[i] * this.micBuffer[i]
      const rawRms = Math.sqrt(sum / this.micBuffer.length)
      const threshold = this.options.noiseGateThreshold ?? 0.02
      const now = performance.now()
      if (rawRms >= threshold) {
        holdUntil = now + 180
      }
      const open = now <= holdUntil
      this.micGateGain.gain.setTargetAtTime(open ? 1 : 0, this.context.currentTime, open ? 0.008 : 0.05)
    }, 20)
  }

  /** True when at least one source is actually producing audio. */
  hasAudio(): boolean {
    return Boolean(this.systemSource || this.micSource)
  }

  async stop(): Promise<void> {
    if (this.gateTimer !== null) {
      window.clearInterval(this.gateTimer)
      this.gateTimer = null
    }
    for (const track of this.systemStream?.getTracks() ?? []) {
      try {
        track.stop()
      } catch {
        /* ignore */
      }
    }
    for (const track of this.micStream?.getTracks() ?? []) {
      try {
        track.stop()
      } catch {
        /* ignore */
      }
    }
    this.systemStream = null
    this.micStream = null
    this.systemSource = null
    this.micSource = null
    this.systemGain = null
    this.micGain = null
    this.micGateGain = null
    this.systemAnalyser = null
    this.micAnalyser = null
    this.destination = null

    if (this.context) {
      try {
        await this.context.close()
      } catch {
        /* ignore */
      }
      this.context = null
    }
  }
}

function rms(buffer: Float32Array): number {
  let sum = 0
  for (let i = 0; i < buffer.length; i++) {
    sum += buffer[i] * buffer[i]
  }
  const value = Math.sqrt(sum / buffer.length)
  // Perceptual curve so quiet speech still moves the meter.
  return Math.min(1, Math.pow(value * 3.2, 0.7))
}
