
import React, { useEffect, useRef, useState } from 'react'
import Phaser from 'phaser'

const TILE = 32
const FIXED_DT = 1/60
const MAX_STEPS = 5

const WORLDS = {
  pushpa:  { name: 'Seshachalam Forest', sky: 0x2b3a2e, ground: 0x8e5a2b, accent: 0xffc05a, water: 0x5dade2, parallax: [0x27462e, 0x2f5a38, 0x3a6b45] },
  rrr:     { name: 'Delhi 1920s',        sky: 0xf5e6cc, ground: 0x7b4f2b, accent: 0x8e8e8e, water: 0x85c1e9, parallax: [0xd8c7a9, 0xc4b18f, 0xb09a76] },
  bahu:    { name: 'Mahishmati',         sky: 0x2e3a4a, ground: 0x6b6156, accent: 0xd4af37, water: 0x3e8cc7, parallax: [0x394655, 0x465564, 0x556473] },
}

const HEROES = {
  smuggler: { name: 'Smuggler', color: 0xe67e22, ability: 'dash',   run: 210, jumpV: 380, airCtrl: 190 },
  ranger:   { name: 'Ranger',   color: 0x1e90ff, ability: 'double', run: 205, jumpV: 390, airCtrl: 195 },
  prince:   { name: 'Prince',   color: 0xb38600, ability: 'pound',  run: 200, jumpV: 370, airCtrl: 185 },
}

const MAP_W = 72, MAP_H = 18
function buildDemoMap() {
  const rows = Array.from({ length: MAP_H }, () => Array(MAP_W).fill(0))
  for (let x = 0; x < MAP_W; x++) rows[MAP_H-2][x] = 1
  for (let x = 0; x < MAP_W; x++) rows[MAP_H-1][x] = 1
  const plats = [
    { y: 13, x0: 6, x1: 16 }, { y: 11, x0: 18, x1: 24 }, { y: 9, x0: 26, x1: 31 },
    { y: 10, x0: 34, x1: 39 }, { y: 8, x0: 42, x1: 47 }, { y: 6, x0: 50, x1: 54 },
  ]
  plats.forEach(p => { for (let x = p.x0; x <= p.x1; x++) rows[p.y][x] = 1; for (let x = p.x0; x <= p.x1; x += 2) rows[p.y-1][x] = 2; })
  rows[12][20] = 5; rows[11][20] = 5; rows[10][20] = 5
  rows[8][30] = 6
  for (let x=10; x<=13; x++) rows[MAP_H-4][x] = 7
  rows[MAP_H-5][13] = 3; rows[MAP_H-5][22] = 3; rows[MAP_H-6][33] = 3; rows[MAP_H-5][44] = 3
  rows[MAP_H-6][MAP_W-6] = 4; rows[MAP_H-5][MAP_W-6] = 1; rows[MAP_H-4][MAP_W-6] = 1
  return rows
}

function drawRounded(scene, obj, w, h, color, r = 6, alpha = 1) {
  const g = scene.add.graphics()
  g.fillStyle(color, alpha); g.fillRoundedRect(-w/2, -h/2, w, h, r)
  const key = g.generateTexture(`round-${color}-${w}x${h}-${Math.random()}`, w, h); g.destroy()
  obj.setTexture(key); obj.setDisplaySize(w, h)
}
function drawHero(scene, spr, color) {
  const w = TILE * 0.8, h = TILE * 1.0
  const g = scene.add.graphics()
  g.fillStyle(color, 1); g.fillRoundedRect(-w/2, -h/2, w, h, 6)
  g.fillStyle(0xffffff, 0.85); g.fillRect(-w/2 + 4, -h/2 + 10, w - 8, 5)
  const key = g.generateTexture(`hero-${color}-${Math.random()}`, w, h); g.destroy()
  spr.setTexture(key); spr.setDisplaySize(w, h)
}

class Particles {
  constructor(scene) { this.scene = scene }
  burst(x, y, count, color, speed = 160) {
    for (let i = 0; i < count; i++) {
      const p = this.scene.add.rectangle(x, y, 3, 3, color).setAlpha(0.9)
      const a = Math.random() * Math.PI * 2
      const vx = Math.cos(a) * (speed * (0.5 + Math.random()))
      const vy = Math.sin(a) * (speed * (0.5 + Math.random()))
      this.scene.tweens.add({ targets: p, x: x + vx, y: y + vy, alpha: 0, duration: 300 + Math.random()*200, onComplete: () => p.destroy() })
    }
  }
  trail(x, y, color) {
    const p = this.scene.add.rectangle(x, y, 4, 2, color).setAlpha(0.7)
    this.scene.tweens.add({ targets: p, y: y + 6, alpha: 0, duration: 200, onComplete: () => p.destroy() })
  }
  dust(x, y) {
    const p = this.scene.add.rectangle(x, y, 6, 3, 0xcccccc).setAlpha(0.8)
    this.scene.tweens.add({ targets: p, y: y - 8, alpha: 0, duration: 220, onComplete: () => p.destroy() })
  }
}

class PlatformerScene extends Phaser.Scene {
  constructor(heroKey, worldKey) {
    super('PlatformerScene')
    this.heroKey = heroKey
    this.worldKey = worldKey
    this.accumulator = 0
    this.coins = 0
    this.lives = 3
    this.coyote = 0
    this.jumpBuffer = 0
    this.doubleAvailable = false
    this.ability = { dashing:false, pound:false }
    this.freezing = 0
  }
  preload() {}
  create() {
    const wcfg = WORLDS[this.worldKey]
    this.cameras.main.setBackgroundColor(wcfg.sky)
    for (let i=0;i<3;i++) {
      const layer = this.add.rectangle(200 + i*400, 340 - i*30, 500, 160, wcfg.parallax[i], 0.35 - i*0.05)
      layer.setScrollFactor(0.25 + i*0.15).setDepth(-3-i)
    }

    this.map = buildDemoMap()
    const ground = this.physics.add.staticGroup()
    const coins = this.physics.add.staticGroup()
    const enemies = this.physics.add.group()
    const brittle = this.physics.add.staticGroup()
    const water = this.physics.add.staticGroup()

    for (let y=0;y<MAP_H;y++) for (let x=0;x<MAP_W;x++) {
      const t = this.map[y][x], px = x*TILE+TILE/2, py = y*TILE+TILE/2
      if (t===1) { const g = ground.create(px,py); drawRounded(this,g,TILE,TILE,wcfg.ground,4) }
      else if (t===2) { const c=coins.create(px,py); drawRounded(this,c,TILE*0.6,TILE*0.6,0xF1C40F,4) }
      else if (t===3) { const e=enemies.create(px,py-8); drawRounded(this,e,TILE*0.9,TILE*0.7,0xC0392B,6); e.body.setBounceX(1).setCollideWorldBounds(true).setVelocityX(60) }
      else if (t===4) { this.add.triangle(px,py-44,0,0,0,44,44,22,wcfg.accent).setOrigin(0.5,1); ground.create(px,py) }
      else if (t===5) { const b=brittle.create(px,py); drawRounded(this,b,TILE,TILE,0xD35400,4) }
      else if (t===6) { this.moving=this.physics.add.image(px,py).setImmovable(true).setVelocityX(75).setCollideWorldBounds(true).setBounce(1,0); drawRounded(this,this.moving,TILE*1.5,TILE*0.5,wcfg.accent,6) }
      else if (t===7) { const w=water.create(px,py); drawRounded(this,w,TILE,TILE,wcfg.water,4,0.8) }
    }

    const hero = HEROES[this.heroKey]
    this.player = this.physics.add.sprite(64,64)
    drawHero(this,this.player,hero.color)
    this.player.body.setSize(TILE*0.7, TILE*0.95); this.player.body.offset.y = 1

    this.cameras.main.setBounds(0,0, MAP_W*TILE, MAP_H*TILE)
    this.physics.world.setBounds(0,0, MAP_W*TILE, MAP_H*TILE)
    this.cameras.main.startFollow(this.player, true, 0.15, 0.15)

    this.physics.add.collider(this.player, ground, () => { this.coyote = 0.12; this.doubleAvailable = (HEROES[this.heroKey].ability==='double'); this.fx.dust(this.player.x, this.player.y+18) })
    if (this.moving) this.physics.add.collider(this.player, this.moving)
    this.physics.add.collider(enemies, ground)
    this.physics.add.overlap(this.player, coins, (_p,c)=>{ c.destroy(); this.coins++; this.refreshHUD(); this.fx.burst(c.x,c.y,6,0xF1C40F,120) })
    this.physics.add.collider(this.player, enemies, (p,e)=>{
      if (p.body.velocity.y > 120) { e.destroy(); p.setVelocityY(-220); this.hitFreeze(80); this.cameras.main.shake(80,0.003); this.fx.burst(e.x,e.y,12,0xC0392B,190) }
      else { this.onHit() }
    })

    this.cursors = this.input.keyboard.createCursorKeys()
    this.keyZ = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.Z)
    this.keyX = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.X)

    this.fx = new Particles(this)
    this.hud = this.add.text(12,12,'',{ fontSize:'14px', color:'#000', backgroundColor:'rgba(255,255,255,0.65)' }).setScrollFactor(0)
    this.refreshHUD()
  }
  refreshHUD() {
    const h = HEROES[this.heroKey]
    const abl = h.ability==='dash'?`Dash${this.ability.dashing?' (ON)':''}`: h.ability==='double'?'Double Jump':'Ground Pound'
    this.hud.setText(`World: ${WORLDS[this.worldKey].name} | Hero: ${h.name}\nCoins: ${this.coins}   Lives: ${this.lives}   Ability: ${abl}`)
  }
  onHit() {
    this.lives--
    this.cameras.main.shake(120, 0.006)
    this.hitFreeze(120)
    if (this.lives <= 0) {
      this.scene.restart()
      this.coins = 0; this.lives = 3; this.coyote = 0; this.jumpBuffer = 0; this.doubleAvailable = false; this.ability = { dashing:false, pound:false }
    } else {
      this.player.setPosition(64, 64)
    }
    this.refreshHUD()
  }
  hitFreeze(ms) { this.freezing = ms / 1000 }
  stepLogic(dt) {
    if (this.freezing > 0) { this.freezing = Math.max(0, this.freezing - dt); return }
    const hero = HEROES[this.heroKey]
    const body = this.player.body
    const onGround = body.blocked.down
    this.coyote = Math.max(0, this.coyote - dt)
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt)

    const left = this.cursors.left?.isDown || this.input.keyboard.addKey('A')?.isDown || this.leftHeld
    const right = this.cursors.right?.isDown || this.input.keyboard.addKey('D')?.isDown || this.rightHeld
    const wantJump = Phaser.Input.Keyboard.JustDown(this.keyZ) || Phaser.Input.Keyboard.JustDown(this.cursors.up) || this.jumpPressed
    if (wantJump) this.jumpBuffer = 0.12, this.jumpPressed = false

    const accel = onGround ? hero.run * 10 : hero.airCtrl * 10
    const maxV = onGround ? hero.run : hero.run + 45
    const dir = (right?1:0) - (left?1:0)
    body.setAccelerationX(dir * accel)
    if (dir === 0) body.setDragX(onGround ? 1200 : 80); else body.setDragX(0)
    body.setMaxVelocity(maxV, 1000)

    if (onGround && this.jumpBuffer > 0) {
      body.setVelocityY(-hero.jumpV); this.jumpBuffer = 0; this.coyote = 0; this.doubleAvailable = (HEROES[this.heroKey].ability==='double')
    } else if (!onGround && this.jumpBuffer > 0 && this.coyote > 0) {
      body.setVelocityY(-hero.jumpV); this.jumpBuffer = 0; this.coyote = 0; this.doubleAvailable = (HEROES[this.heroKey].ability==='double')
    } else if (!onGround && wantJump && this.doubleAvailable && HEROES[this.heroKey].ability === 'double') {
      body.setVelocityY(-hero.jumpV * 0.92); this.doubleAvailable = false
    }

    const abilityDown = this.keyX.isDown || this.abilityHeld
    if (HEROES[this.heroKey].ability === 'dash') {
      if (abilityDown && onGround && !this.ability.dashing) {
        this.ability.dashing = true
        const dirX = body.velocity.x >= 0 ? 1 : -1
        body.setVelocityX(dirX * (maxV + 220))
        for (let i=0;i<6;i++) this.fx.trail(this.player.x - dirX*2*i, this.player.y, 0xe67e22)
        this.time.delayedCall(160, () => { this.ability.dashing = false })
      }
    } else if (HEROES[this.heroKey].ability === 'pound') {
      this.ability.pound = (!onGround && abilityDown)
      if (this.ability.pound) body.setVelocityY(520)
    }

    if (body.velocity.x !== 0) this.player.setFlipX(body.velocity.x < 0)

    if (this.player.x > (MAP_W - 4) * TILE) {
      this.scene.pause()
      const t = this.add.text(this.player.x - 80, this.player.y - 100, 'LEVEL CLEAR!', { fontSize: '20px', color: '#fff', backgroundColor: '#2ecc71'})
      t.setScrollFactor(0)
    }
  }
  update(_, delta) {
    this.accumulator += Math.min(0.25, delta/1000)
    let steps = 0
    while (this.accumulator >= FIXED_DT && steps < MAX_STEPS) {
      this.stepLogic(FIXED_DT)
      this.accumulator -= FIXED_DT
      steps++
    }
  }
}

function Game({ hero, world, zoom }) {
  const mountRef = useRef(null)
  const gameRef = useRef(null)
  useEffect(() => {
    if (!mountRef.current) return
    if (gameRef.current) { gameRef.current.destroy(true); gameRef.current = null }
    const cfg = {
      type: Phaser.AUTO,
      width: window.innerWidth,
      height: window.innerHeight,
      parent: mountRef.current,
      physics: { default: 'arcade', arcade: { gravity: { y: 1000 }, debug: false } },
      scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH, zoom },
      scene: [new PlatformerScene(hero, world)],
      backgroundColor: WORLDS[world].sky,
      render: { pixelArt: true, antialias: false },
      fps: { target: 60, min: 30, forceSetTimeOut: true }
    }
    const g = new Phaser.Game(cfg)
    gameRef.current = g
    const onResize = () => g?.scale.resize(window.innerWidth, window.innerHeight)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [hero, world, zoom])
  return <div ref={mountRef} style={{ position: 'absolute', inset: 0 }} />
}

export default function App() {
  const [hero, setHero] = useState('smuggler')
  const [world, setWorld] = useState('pushpa')
  const [zoom, setZoom] = useState(1)
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    const scene = window.__phaser?.scene?.getScene?.('PlatformerScene')
    if (!scene) return
    paused ? scene.scene.pause() : scene.scene.resume()
  }, [paused])
  return (
    <div style={{ width:'100%', height:'100%', position:'relative' }}>
      <Game hero={hero} world={world} zoom={zoom} />
      <div className="overlay">
        <label>Hero:&nbsp;
          <select value={hero} onChange={e=>setHero(e.target.value)}>
            <option value="smuggler">Smuggler (Dash)</option>
            <option value="ranger">Ranger (Double)</option>
            <option value="prince">Prince (Pound)</option>
          </select>
        </label>
        <label>World:&nbsp;
          <select value={world} onChange={e=>setWorld(e.target.value)}>
            <option value="pushpa">Seshachalam</option>
            <option value="rrr">Delhi 1920s</option>
            <option value="bahu">Mahishmati</option>
          </select>
        </label>
        <label>Zoom:&nbsp;
          <input type="range" min="0.75" max="1.5" step="0.05" value={zoom} onChange={e=>setZoom(parseFloat(e.target.value))} />
        </label>
        <button className="btn" onClick={()=>setPaused(p=>!p)}>{paused?'Resume':'Pause'}</button>
        <button className="btn" onClick={()=>setWorld(world)}>Restart</button>
        <span style={{ fontSize: 12, opacity: 0.8 }}>Controls: ←/→, Z jump, X ability</span>
      </div>
      <div className="mobileLeft">
        <button className="btn" onTouchStart={()=>{ const s=window.__phaser?.scene?.getScene?.('PlatformerScene'); if(s) s.leftHeld=true }} onTouchEnd={()=>{ const s=window.__phaser?.scene?.getScene?.('PlatformerScene'); if(s) s.leftHeld=false }}>◀</button>
        <button className="btn" onTouchStart={()=>{ const s=window.__phaser?.scene?.getScene?.('PlatformerScene'); if(s) s.rightHeld=true }} onTouchEnd={()=>{ const s=window.__phaser?.scene?.getScene?.('PlatformerScene'); if(s) s.rightHeld=false }}>▶</button>
      </div>
      <div className="mobileRight">
        <button className="btn" onTouchStart={()=>{ const s=window.__phaser?.scene?.getScene?.('PlatformerScene'); if(s) s.jumpPressed=true }} onTouchEnd={()=>{}}>Jump</button>
        <button className="btn" onTouchStart={()=>{ const s=window.__phaser?.scene?.getScene?.('PlatformerScene'); if(s) s.abilityHeld=true }} onTouchEnd={()=>{ const s=window.__phaser?.scene?.getScene?.('PlatformerScene'); if(s) s.abilityHeld=false }}>B</button>
      </div>
    </div>
  )
}
