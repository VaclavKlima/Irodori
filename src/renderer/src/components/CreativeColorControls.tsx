import { useState, type CSSProperties } from 'react'
import { RotateCcw } from 'lucide-react'
import {
  colorRangeIds,
  neutralColorMixer,
  type ColorMixerSettings,
  type ColorRangeAmounts,
} from '../../../shared/color-mixer'
import {
  gradingToneIds,
  neutralColorGrading,
  type ColorGradingSettings,
  type GradingTone,
} from '../../../shared/color-grading'
import { creativeColorCapabilities as capabilities } from '../../../shared/creative-color-controls'
import {
  DEFAULT_CREATIVE_COLOR_SELECTION,
  type CreativeColorSelection,
} from '../../../shared/workspace'
import type { EditController } from '../hooks/useEdits'
import type { MasksController } from '../hooks/useMasks'
import { AdjustmentInput } from './AdjustmentInput'
import { GradingWheel } from './GradingWheel'
import { InspectorSection } from './InspectorSection'
import { IconButton } from './ui/Controls'
import styles from './CreativeColorControls.module.css'

type Props = ({ edits: EditController; previewReady: boolean } | { masks: MasksController }) & {
  selection: CreativeColorSelection
  onSelectionChange: (selection: CreativeColorSelection) => void
}
const title = (id: string) => id[0].toUpperCase() + id.slice(1)

type ColorChange = { colorMixer: ColorMixerSettings } | { colorGrading: ColorGradingSettings }

/** Only the owner handles drafts, commits and cancellation. The fields are shared. */
function colorEditor(props: Props) {
  const local = 'masks' in props
  const { flush, cancel } = local ? props.masks : props.edits
  const values = local ? props.masks.colorValues : props.edits.adjustments
  const unavailable = local ? !props.masks.supported : !props.edits.state || !props.previewReady
  const busy = local ? props.masks.busy : props.edits.saving
  return {
    mixer: values.colorMixer ?? neutralColorMixer,
    grade: values.colorGrading ?? neutralColorGrading,
    owner: local ? `${props.masks.photoId}:${props.masks.selectedId}` : props.edits.state?.photoId,
    input: {
      resetKey: local ? props.masks.resetKey : props.edits.state?.revision,
      disabled: unavailable,
      busy,
      onCommit: () => void flush().catch(() => undefined),
      onCancel: cancel,
    },
    disabled: unavailable || busy,
    local,
    change: (patch: ColorChange) =>
      local ? props.masks.changeColor(patch) : void props.edits.change(patch),
    reset: (patch: ColorChange) => {
      if (!local)
        void props.edits
          .change(patch)
          .then(flush)
          .catch(() => undefined)
      else if (props.masks.selectedId)
        props.masks.update({ kind: 'update', id: props.masks.selectedId, color: patch })
    },
    select: (selection: CreativeColorSelection) => {
      void flush()
        .then(() => props.onSelectionChange(selection))
        .catch(() => undefined)
    },
  }
}

export function MaskCreativeColorControls({ masks }: { masks: MasksController }) {
  const [selection, onSelectionChange] = useState(DEFAULT_CREATIVE_COLOR_SELECTION)
  const [mixer, setMixer] = useState(false)
  const [grading, setGrading] = useState(false)
  const [blending, setBlending] = useState(false)
  const props = { masks, selection, onSelectionChange }
  const { reset } = colorEditor(props)
  return (
    <>
      <InspectorSection
        id="mask-color-mixer-controls"
        title="Color Mixer"
        expanded={mixer}
        onToggle={() => setMixer(!mixer)}
        headerActions={
          <IconButton
            icon={RotateCcw}
            label="Reset mask Color Mixer"
            disabled={!masks.available}
            onClick={() => reset({ colorMixer: neutralColorMixer })}
          />
        }
      >
        <ColorMixerControls {...props} />
      </InspectorSection>
      <ColorGradingControls
        {...props}
        expanded={grading}
        onToggle={() => setGrading(!grading)}
        blendingExpanded={blending}
        onBlendingToggle={() => setBlending(!blending)}
      />
    </>
  )
}

export function ColorMixerControls(props: Props) {
  const { selection } = props
  const { mixer, local, owner, input, disabled, select, change, reset } = colorEditor(props),
    selected = selection.range,
    changeRange = (key: keyof ColorRangeAmounts, value: number) =>
      change({
        colorMixer: {
          ...mixer,
          ranges: { ...mixer.ranges, [selected]: { ...mixer.ranges[selected], [key]: value } },
        },
      })
  return (
    <>
      <div className={styles.ranges} role="group" aria-label="Color mixer range">
        {colorRangeIds.map((id) => (
          <button
            type="button"
            key={id}
            style={
              {
                '--range-color': {
                  red: '#d77b77',
                  orange: '#d7a071',
                  yellow: '#d3c36c',
                  green: '#85b27b',
                  aqua: '#75b9b5',
                  blue: '#849fd3',
                  purple: '#ae8bcb',
                  magenta: '#ca8fb9',
                }[id],
              } as CSSProperties
            }
            aria-pressed={selected === id}
            aria-description={
              Object.values(mixer.ranges[id]).some((v) => v !== 0) ? 'Modified' : undefined
            }
            onClick={() => select({ ...selection, range: id })}
          >
            <span className={styles.swatch} aria-hidden="true" />
            {title(id)}
          </button>
        ))}
      </div>
      {(['hue', 'saturation', 'luminance'] as const).map((key) => (
        <AdjustmentInput
          key={`${owner}-${selected}-${key}`}
          label={local ? `Local ${title(selected)} ${title(key)}` : title(key)}
          value={mixer.ranges[selected][key]}
          {...capabilities.colorMixer.parameters[key]}
          unit={undefined}
          {...input}
          onChange={(value) => changeRange(key, value)}
        />
      ))}
      <p className={styles.help}>
        Hue shifts up to 30°. Luminance adjusts up to one stop. Neighboring ranges blend smoothly.
      </p>
      {!local && (
        <button
          type="button"
          className={styles.reset}
          disabled={disabled}
          onClick={() => reset({ colorMixer: neutralColorMixer })}
        >
          <RotateCcw size={12} aria-hidden="true" />
          Reset color mixer
        </button>
      )}
    </>
  )
}
export function ColorGradingControls(
  props: Props & {
    expanded: boolean
    onToggle: () => void
    blendingExpanded: boolean
    onBlendingToggle: () => void
  },
) {
  const { selection, expanded, onToggle, blendingExpanded, onBlendingToggle } = props
  const { grade, local, owner, input, disabled, change, select, reset } = colorEditor(props),
    selected = selection.tone,
    changeTone = (value: Partial<GradingTone>) =>
      change({
        colorGrading: {
          ...grade,
          tones: { ...grade.tones, [selected]: { ...grade.tones[selected], ...value } },
        },
      })
  const resetGrade = () => reset({ colorGrading: neutralColorGrading })
  const blending = (
    <InspectorSection
      id={local ? 'mask-tone-blending-controls' : 'tone-blending-controls'}
      title="Tone blending"
      expanded={blendingExpanded}
      onToggle={onBlendingToggle}
    >
      {(['blending', 'balance'] as const).map((key) => (
        <AdjustmentInput
          key={`${owner}-${key}`}
          label={local ? `Local ${title(key)}` : title(key)}
          value={grade[key]}
          {...capabilities.colorGrading.parameters[key]}
          unit={undefined}
          {...input}
          onChange={(value) => change({ colorGrading: { ...grade, [key]: value } })}
        />
      ))}
      <p className={styles.help}>
        Blending widens tonal transitions. Balance shifts the grade toward shadows or highlights.
        Zero saturation keeps the chosen hue for later.
      </p>
    </InspectorSection>
  )
  return (
    <>
      <InspectorSection
        id={local ? 'mask-color-grading-controls' : 'color-grading-controls'}
        title="Color Grading"
        heading={local ? 'Color Grading' : 'Color grading'}
        expanded={expanded}
        onToggle={onToggle}
        headerActions={
          local && (
            <IconButton
              icon={RotateCcw}
              label="Reset mask Color Grading"
              disabled={disabled}
              onClick={resetGrade}
            />
          )
        }
      >
        <div className={styles.tones} role="group" aria-label="Color grading tone">
          {gradingToneIds.map((id) => (
            <button
              type="button"
              key={id}
              aria-pressed={selected === id}
              onClick={() => select({ ...selection, tone: id })}
            >
              {title(id)}
            </button>
          ))}
        </div>
        <GradingWheel
          key={`${owner}-${selected}`}
          label={local ? `Local ${title(selected)}` : title(selected)}
          value={grade.tones[selected]}
          disabled={disabled}
          resetKey={input.resetKey}
          onChange={changeTone}
          onCommit={input.onCommit}
          onCancel={input.onCancel}
        />
        <p className={styles.help}>Set the tint with Hue and Saturation.</p>
        {(['hue', 'saturation', 'luminance'] as const).map((key) => (
          <AdjustmentInput
            key={`${owner}-${selected}-${key}`}
            label={local ? `Local ${title(selected)} ${title(key)}` : title(key)}
            value={grade.tones[selected][key]}
            {...capabilities.colorGrading.parameters[key]}
            unit={key === 'hue' ? '°' : undefined}
            {...input}
            onChange={(value) => changeTone({ [key]: value })}
          />
        ))}
        {local ? (
          blending
        ) : (
          <button type="button" className={styles.reset} disabled={disabled} onClick={resetGrade}>
            <RotateCcw size={12} aria-hidden="true" />
            Reset color grading
          </button>
        )}
      </InspectorSection>
      {!local && blending}
    </>
  )
}
