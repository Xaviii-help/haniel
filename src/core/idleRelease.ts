/** Frees the graphics card once HANIEL has been unused for a while; never in the middle of something. */
export class IdleRelease {
  private timer: ReturnType<typeof setTimeout> | undefined
  private seconds: number
  private inUse: () => boolean
  private release: () => void

  constructor(seconds: number, inUse: () => boolean, release: () => void) {
    this.seconds = seconds
    this.inUse = inUse
    this.release = release
  }

  /** Something just happened: start counting again. */
  touch() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      if (this.inUse()) this.touch()
      else this.release()
    }, this.seconds * 1000)
  }
}
