export type SoundEffect =
    | 'click'
    | 'draw'
    | 'unicorn'
    | 'magic'
    | 'neigh'
    | 'upgrade'
    | 'downgrade'
    | 'win';

class SoundEngine {
    private ctx: AudioContext | null = null;
    private muted = false;

    private getContext(): AudioContext | null {
        if (typeof window === 'undefined') return null;
        if (!this.ctx) {
            const AudioCtx =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            if (!AudioCtx) return null;
            this.ctx = new AudioCtx();
        }
        if (this.ctx.state === 'suspended') {
            void this.ctx.resume();
        }
        return this.ctx;
    }

    public isMuted(): boolean {
        return this.muted;
    }

    public setMuted(value: boolean): void {
        this.muted = value;
    }

    public toggleMute(): boolean {
        this.muted = !this.muted;
        if (!this.muted) {
            this.play('click');
        }
        return this.muted;
    }

    private playTone(
        ctx: AudioContext,
        freq: number,
        startTime: number,
        duration: number,
        type: OscillatorType = 'sine',
        peakGain = 0.14,
        slideToFreq?: number
    ) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, startTime);
        if (slideToFreq) {
            osc.frequency.exponentialRampToValueAtTime(slideToFreq, startTime + duration);
        }

        gain.gain.setValueAtTime(0.001, startTime);
        gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startTime);
        osc.stop(startTime + duration + 0.02);
    }

    public play(effect: SoundEffect): void {
        if (this.muted) return;
        const ctx = this.getContext();
        if (!ctx) return;

        const now = ctx.currentTime;

        switch (effect) {
            case 'click':
                this.playTone(ctx, 680, now, 0.07, 'sine', 0.1, 880);
                break;

            case 'draw':
                this.playTone(ctx, 420, now, 0.08, 'triangle', 0.12, 720);
                break;

            case 'unicorn': {
                // 夢幻星光風鈴琶音
                const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
                notes.forEach((n, i) => {
                    this.playTone(ctx, n, now + i * 0.065, 0.28, 'sine', 0.11);
                });
                break;
            }

            case 'magic': {
                // 柔和閃爍魔法光束
                const notes = [587.33, 880, 739.99, 1174.66];
                notes.forEach((n, i) => {
                    this.playTone(ctx, n, now + i * 0.055, 0.22, 'triangle', 0.11);
                });
                break;
            }

            case 'neigh':
                // 俏皮阻擋嘟嘟聲
                this.playTone(ctx, 520, now, 0.11, 'sawtooth', 0.08, 300);
                this.playTone(ctx, 360, now + 0.12, 0.16, 'sawtooth', 0.08, 220);
                break;

            case 'upgrade':
                this.playTone(ctx, 659.25, now, 0.12, 'triangle', 0.11);
                this.playTone(ctx, 987.77, now + 0.09, 0.24, 'sine', 0.12);
                break;

            case 'downgrade':
                this.playTone(ctx, 440, now, 0.14, 'triangle', 0.11, 330);
                this.playTone(ctx, 311.13, now + 0.12, 0.22, 'triangle', 0.1, 240);
                break;

            case 'win': {
                const fanfare = [523.25, 659.25, 783.99, 1046.5, 987.77, 1318.5];
                fanfare.forEach((n, i) => {
                    this.playTone(ctx, n, now + i * 0.09, 0.35, 'triangle', 0.13);
                });
                break;
            }
        }
    }
}

export const soundEngine = new SoundEngine();