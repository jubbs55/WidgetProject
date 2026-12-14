import { useEffect, useMemo, useRef, useState } from 'react'
import { ParamControl } from '../../../components/explorer'
import { Tex } from '../../../components/tex'
import { MetricsDisplay, WidgetShell } from '../../../components/widget'
import { formatNumber } from '../../../utils/format'
import { clampPoint, MODES, PRESETS, sampleTrace, selectSlice, SURFACE_TEX } from './math'
import type { Point } from './math'
import { createPlot } from './scene'
import type { CameraAction, Layers, PlotState } from './scene'
import TracePlot from './TracePlot'

const LAYERS = {
  plane: 'Slicing plane',
  trace: 'Trace curve',
  tangent: 'Tangent line',
  axes: 'Axes and grid',
} satisfies Record<keyof Layers, string>

const CAMERA_BUTTONS: { action: CameraAction; label: string; text: string }[] = [
  { action: 'left', label: 'Rotate left', text: '←' },
  { action: 'right', label: 'Rotate right', text: '→' },
  { action: 'up', label: 'Rotate up', text: '↑' },
  { action: 'down', label: 'Rotate down', text: '↓' },
  { action: 'in', label: 'Zoom in', text: '+' },
  { action: 'out', label: 'Zoom out', text: '−' },
  { action: 'reset', label: 'Reset camera', text: 'Reset camera' },
]

function formatSlope(value: number) {
  if (Math.abs(value) < 1e-12) return '0'
  return Math.abs(value) < 0.001 ? value.toExponential(2) : formatNumber(value, 3)
}

type Mode = keyof typeof MODES

function interpretation(mode: Mode, value: number) {
  const { firstAxis, changeAxis, surface } = MODES[mode]
  const sign = Math.abs(value) < 1e-12 ? 0 : Math.sign(value)
  if (surface === 'f') {
    if (sign === 0) return `The tangent is horizontal in the ${firstAxis} direction at this point.`
    return `Height ${sign > 0 ? 'increases' : 'decreases'} as ${firstAxis} increases near this point.`
  }
  if (sign === 0) return `The ${firstAxis}-direction slope has zero instantaneous change as ${changeAxis} varies here.`
  return `The ${firstAxis}-direction slope ${sign > 0 ? 'increases' : 'decreases'} as ${changeAxis} increases near this point.`
}

export default function PartialDerivativesExplorer() {
  const [preset, setPreset] = useState(PRESETS[0])
  const [mode, setMode] = useState<Mode>('fx')
  const [point, setPoint] = useState<Point>({ x: 0, y: 0 })
  const [showOriginal, setShowOriginal] = useState(false)
  const [show2D, setShow2D] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [layers, setLayers] = useState<Layers>({ plane: true, trace: true, tangent: true, axes: true })
  const host = useRef<HTMLDivElement>(null)
  const plot = useRef<ReturnType<typeof createPlot> | null>(null)

  const currentMode = MODES[mode]
  const secondOrder = currentMode.surface !== 'f'
  const slice = useMemo(() => selectSlice(mode, showOriginal), [mode, showOriginal])
  const trace = useMemo(() => sampleTrace(preset, slice, point), [preset, slice, point])
  const plotState: PlotState = useMemo(() => ({ preset, slice, point, layers, trace }), [preset, slice, point, layers, trace])
  const value = preset.expressions[mode].evaluate(point.x, point.y)
  const tangentSlope = preset.expressions[slice.slope].evaluate(point.x, point.y)
  const fixedAxis = slice.axis === 'x' ? 'y' : 'x'
  const sourceSlopeMode = currentMode.firstAxis === 'x' ? 'fx' : 'fy'

  useEffect(() => {
    const previousTitle = document.title
    document.title = 'Partial Derivatives Explorer · Class Resources'
    return () => { document.title = previousTitle }
  }, [])

  useEffect(() => {
    const element = host.current
    if (!element) return
    let instance: ReturnType<typeof createPlot> | undefined
    let failureFrame = 0
    const onUnavailable = () => { failureFrame = requestAnimationFrame(() => setUnavailable(true)) }
    try {
      instance = createPlot(element, onUnavailable)
      plot.current = instance
    } catch {
      onUnavailable()
    }
    return () => {
      cancelAnimationFrame(failureFrame)
      instance?.dispose()
      plot.current = null
    }
  }, [unavailable])

  useEffect(() => { plot.current?.update(plotState) }, [plotState])

  function changePreset(id: string) {
    const next = PRESETS.find(entry => entry.id === id)
    if (!next) return
    setPreset(next)
    setPoint(current => clampPoint(next, current))
  }

  const controls = (
    <section className="panel pd-panel" aria-labelledby="pd-controls-title">
      <h2 id="pd-controls-title" className="eyebrow red">Controls</h2>
      <div className="pd-field">
        <label className="label" htmlFor="pd-preset">Surface preset</label>
        <select id="pd-preset" className="select" value={preset.id} onChange={event => changePreset(event.target.value)}>
          {PRESETS.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
        </select>
      </div>
      <div className="pd-field">
        <label className="label" htmlFor="pd-mode">Derivative</label>
        <select id="pd-mode" className="select" value={mode} onChange={event => setMode(event.target.value as Mode)}>
          {(Object.keys(MODES) as Mode[]).map(key => <option key={key} value={key}>{MODES[key].label}</option>)}
        </select>
      </div>
      {(['x', 'y'] as const).map(axis => (
        <ParamControl
          key={axis}
          id={`pd-${axis}-point`}
          term={`${axis}₀`}
          label={`${axis} coordinate`}
          value={point[axis]}
          min={preset.domain[axis][0]}
          max={preset.domain[axis][1]}
          typedMin={preset.domain[axis][0]}
          typedMax={preset.domain[axis][1]}
          step={preset.step}
          defaultValue={0}
          format={number => formatNumber(number, 2)}
          onChange={number => setPoint(current => ({ ...current, [axis]: number }))}
        />
      ))}
    </section>
  )

  const info = (
    <section className="panel pd-panel pd-explanation" aria-labelledby="pd-explanation-title">
      <h2 id="pd-explanation-title" className="eyebrow red">What the slope means</h2>
      <p>
        {secondOrder
          ? `The second partial measures how the ${currentMode.firstAxis}-direction slope changes as ${currentMode.changeAxis} varies.`
          : `Hold ${fixedAxis} fixed. The first partial is the tangent slope along the ${slice.axis} direction.`}
      </p>
      <p className="pd-equation"><Tex tex={`${currentMode.tex} = ${preset.expressions[mode].tex}`} /></p>
      <MetricsDisplay metrics={[{
        label: `Value at (${formatNumber(point.x, 2)}, ${formatNumber(point.y, 2)})`,
        value: formatSlope(value),
      }]} />
      <p>{interpretation(mode, value)}</p>
      {secondOrder && showOriginal && (
        <p className="callout">
          The selected tangent here shows <Tex tex={SURFACE_TEX[sourceSlopeMode]} />.
          Switch to the derivative surface to see the second partial as a tangent slope.
        </p>
      )}
    </section>
  )

  return (
    <main className="page xp-page pd-page">
      <div className="container container--wide">
        <section className="panel xp-hero">
          <div className="eyebrow">Math Explorer</div>
          <div className="xp-hero__row">
            <div className="xp-hero__copy">
              <h1 className="h2 xp-hero__title">Partial Derivatives Explorer</h1>
              <p className="lead xp-hero__lead">Slice a surface to see its slope, then explore how that slope changes.</p>
            </div>
          </div>
        </section>
        <WidgetShell className="pd-shell" controls={controls} info={info}>
          <section className={`canvas-card pd-plot pd-direction--${slice.axis}`} aria-label="Surface and tangent">
            <div className="pd-plot-heading">
              <h2 className="eyebrow red">{slice.surface === 'f' ? 'Original surface' : 'Derivative surface'}</h2>
              {secondOrder && (
                <div className="segment-group pd-switch" role="group" aria-label="Surface view">
                  <button type="button" className={showOriginal ? 'segment active' : 'segment'}
                    aria-pressed={showOriginal} onClick={() => setShowOriginal(true)}>
                    Original
                  </button>
                  <button type="button" className={showOriginal ? 'segment' : 'segment active'}
                    aria-pressed={!showOriginal} onClick={() => setShowOriginal(false)}>
                    Derivative
                  </button>
                </div>
              )}
            </div>
            <p className="pd-equation">
              <Tex tex={`z = ${SURFACE_TEX[slice.surface]}(x,y) = ${preset.expressions[slice.surface].tex}`} />
            </p>
            {!unavailable && (
              <>
                <div className="canvas-card__area pd-viewport" ref={host} />
                <div className="pd-camera" role="group" aria-label="Camera controls">
                  {CAMERA_BUTTONS.map(({ action, label, text }) => (
                    <button key={action} type="button" className="btn btn--outline" aria-label={label}
                      onClick={() => plot.current?.moveCamera(action)}>{text}</button>
                  ))}
                </div>
                <p className="pd-caption">Drag to rotate. Pinch, scroll over the plot, or use the buttons to zoom.</p>
              </>
            )}
            {unavailable && <p className="alert alert--info" role="status">3D is unavailable. Explore the same slice in the 2D trace below.</p>}
            <p className="pd-caption">
              Slice <Tex tex={`${fixedAxis} = ${formatNumber(point[fixedAxis], 2)}`} />.
              {' '}Tangent slope <Tex tex={slice.surface === 'f' ? SURFACE_TEX[sourceSlopeMode] : currentMode.tex} />{' '}
              <strong>= {formatSlope(tangentSlope)}</strong>.
            </p>
            <div className="legend-key pd-legend" aria-label="Plot legend">
              <span className="legend-key__item"><i className="pd-key pd-key--x" />x direction</span>
              <span className="legend-key__item"><i className="pd-key pd-key--y" />y direction</span>
              <span className="legend-key__item"><i className="pd-key pd-key--point" />Selected point</span>
              {layers.trace && <span className="legend-key__item"><i className="pd-key pd-key--trace" />Trace</span>}
              {layers.tangent && <span className="legend-key__item"><i className="pd-key pd-key--tangent" />Tangent</span>}
              {layers.tangent && slice.nearbyAxis && !unavailable && (
                <span className="legend-key__item"><i className="pd-key pd-key--nearby" />Nearby tangents</span>
              )}
            </div>
            <fieldset className="pd-layers">
              <legend className="eyebrow">Visible layers</legend>
              {(Object.keys(LAYERS) as (keyof Layers)[]).map(layer => (
                <label key={layer}>
                  <input type="checkbox" checked={layers[layer] && !(unavailable && layer === 'plane')}
                    disabled={unavailable && layer === 'plane'} onChange={event => {
                      const checked = event.target.checked
                      setLayers(current => ({ ...current, [layer]: checked }))
                    }} />
                  {LAYERS[layer]}
                </label>
              ))}
            </fieldset>
            {!unavailable && (
              <button type="button" className="btn btn--outline pd-trace-toggle" aria-expanded={show2D}
                aria-controls={show2D ? 'pd-trace-view' : undefined} onClick={() => setShow2D(current => !current)}>
                {show2D ? 'Hide 2D trace' : 'Show 2D trace'}
              </button>
            )}
            {(show2D || unavailable) && <TracePlot {...plotState} />}
          </section>
        </WidgetShell>
      </div>
    </main>
  )
}
