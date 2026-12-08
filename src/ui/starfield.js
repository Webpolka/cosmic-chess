/**
 * Animated starfield: three parallax layers, drifting neon dust and the odd
 * shooting star. Pauses when the tab is hidden and honours reduced motion.
 */

const LAYERS = [
  { count: 90, speed: 3.2, size: [0.6, 1.2], alpha: [0.25, 0.55] },
  { count: 55, speed: 6.5, size: [1, 1.8], alpha: [0.4, 0.75] },
  { count: 26, speed: 11, size: [1.4, 2.4], alpha: [0.6, 1] },
]

const COLORS = ['#dff6ff', '#9fdcff', '#c3b6ff', '#8ff6e3']

export class Starfield {
  constructor(canvas) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d', { alpha: true })
    this.stars = []
    this.dust = []
    this.shooting = []
    this.running = false
    this.lastTime = 0
    this.width = 0
    this.height = 0
    this.dpr = 1
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    this.nextShoot = 4000
    this.frame = null
    this.#resize()
    this.#build()
    this.#listen()
    this.start()
  }

  #listen() {
    window.addEventListener('resize', () => {
      this.#resize()
      this.#build()
    })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.stop()
      else this.start()
    })
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    mq.addEventListener?.('change', (e) => {
      this.reduced = e.matches
      if (this.reduced) this.stop()
      else this.start()
    })
  }

  #resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    this.width = window.innerWidth
    this.height = window.innerHeight
    this.canvas.width = Math.floor(this.width * this.dpr)
    this.canvas.height = Math.floor(this.height * this.dpr)
    this.canvas.style.width = `${this.width}px`
    this.canvas.style.height = `${this.height}px`
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
  }

  #build() {
    const mobile = this.width < 640
    this.stars = []
    for (const layer of LAYERS) {
      const count = Math.round(layer.count * (mobile ? 0.55 : 1) * (this.width / 1440 + 0.55))
      for (let i = 0; i < count; i += 1) {
        this.stars.push({
          x: Math.random() * this.width,
          y: Math.random() * this.height,
          r: layer.size[0] + Math.random() * (layer.size[1] - layer.size[0]),
          speed: layer.speed * (0.6 + Math.random() * 0.8),
          alpha: layer.alpha[0] + Math.random() * (layer.alpha[1] - layer.alpha[0]),
          twinkle: 0.4 + Math.random() * 1.8,
          phase: Math.random() * Math.PI * 2,
          color: COLORS[(Math.random() * COLORS.length) | 0],
        })
      }
    }
    this.dust = Array.from({ length: mobile ? 10 : 18 }, () => ({
      x: Math.random() * this.width,
      y: Math.random() * this.height,
      r: 18 + Math.random() * 55,
      speed: 2 + Math.random() * 5,
      alpha: 0.03 + Math.random() * 0.05,
      color: Math.random() > 0.5 ? '57, 215, 255' : '141, 123, 255',
    }))
  }

  start() {
    if (this.running || this.reduced) {
      if (this.reduced) this.drawStatic()
      return
    }
    this.running = true
    this.lastTime = performance.now()
    const loop = (time) => {
      if (!this.running) return
      const dt = Math.min(64, time - this.lastTime)
      this.lastTime = time
      this.#update(dt, time)
      this.#draw(time)
      this.frame = requestAnimationFrame(loop)
    }
    this.frame = requestAnimationFrame(loop)
  }

  stop() {
    this.running = false
    if (this.frame) cancelAnimationFrame(this.frame)
    this.frame = null
  }

  #update(dt, time) {
    const drift = dt / 1000
    for (const star of this.stars) {
      star.y += star.speed * drift
      if (star.y > this.height + 2) {
        star.y = -2
        star.x = Math.random() * this.width
      }
    }
    for (const d of this.dust) {
      d.y -= d.speed * drift * 0.3
      if (d.y < -d.r) {
        d.y = this.height + d.r
        d.x = Math.random() * this.width
      }
    }
    this.nextShoot -= dt
    if (this.nextShoot <= 0 && this.shooting.length < 2) {
      this.nextShoot = 5000 + Math.random() * 7000
      const startX = Math.random() * this.width
      this.shooting.push({
        x: startX,
        y: Math.random() * this.height * 0.4,
        vx: 0.42 + Math.random() * 0.25,
        vy: 0.22 + Math.random() * 0.2,
        life: 0,
        max: 900 + Math.random() * 500,
      })
    }
    this.shooting = this.shooting.filter((s) => {
      s.life += dt
      s.x += s.vx * dt
      s.y += s.vy * dt
      return s.life < s.max
    })
  }

  #draw(time) {
    const ctx = this.ctx
    ctx.clearRect(0, 0, this.width, this.height)

    for (const d of this.dust) {
      const g = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, d.r)
      g.addColorStop(0, `rgba(${d.color}, ${d.alpha})`)
      g.addColorStop(1, `rgba(${d.color}, 0)`)
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2)
      ctx.fill()
    }

    for (const star of this.stars) {
      const tw = 0.65 + 0.35 * Math.sin(time / 1000 * star.twinkle + star.phase)
      ctx.globalAlpha = star.alpha * tw
      ctx.fillStyle = star.color
      ctx.beginPath()
      ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    for (const s of this.shooting) {
      const fade = Math.sin((s.life / s.max) * Math.PI)
      const len = 90
      const g = ctx.createLinearGradient(s.x, s.y, s.x - s.vx * len, s.y - s.vy * len)
      g.addColorStop(0, `rgba(220, 250, 255, ${0.85 * fade})`)
      g.addColorStop(0.4, `rgba(140, 210, 255, ${0.35 * fade})`)
      g.addColorStop(1, 'rgba(140, 210, 255, 0)')
      ctx.strokeStyle = g
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.moveTo(s.x, s.y)
      ctx.lineTo(s.x - s.vx * len, s.y - s.vy * len)
      ctx.stroke()
    }
  }

  drawStatic() {
    const ctx = this.ctx
    ctx.clearRect(0, 0, this.width, this.height)
    for (const star of this.stars) {
      ctx.globalAlpha = star.alpha
      ctx.fillStyle = star.color
      ctx.beginPath()
      ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }
}
