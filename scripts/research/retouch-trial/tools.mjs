const obj = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  required,
})
const text = { type: 'string', minLength: 1, maxLength: 900 }
const tuple = (n) => ({
  type: 'array',
  items: { type: 'integer', minimum: 0 },
  minItems: n,
  maxItems: n,
})
const owner = {
  requestId: { type: 'string', description: 'Frozen requestId from the Irodori prompt hook.' },
}
const bound = {
  ...owner,
  frame: { type: 'string', description: 'Exact frame token returned by context.' },
}
const band = obj({ top: tuple(4), bottom: tuple(4) })
const region = obj(
  {
    target: {
      type: 'array',
      items: tuple(2),
      minItems: 3,
      maxItems: 16,
      description:
        'Native [x,y] polygon around the defective area. Only covered pixels can change.',
    },
    donor: {
      ...tuple(4),
      description:
        'Clean rectangle [x,y,width,height] in the original, ideally at similar scale and larger than the target. For bands include the corresponding paint AND gaps.',
    },
    slope: {
      type: 'number',
      minimum: -1,
      maximum: 1,
      description: 'Rise per pixel across a textured surface.',
    },
    bands: {
      type: 'array',
      items: band,
      maxItems: 12,
      description:
        'For stripes, list each supported stripe from top to bottom. Give BOTH edges as [xLeft,yLeft,xRight,yRight], joining clean visible ends across the mask. Unsupported outer surfaces retain the fill.',
    },
  },
  ['target', 'donor'],
)
const observation = obj({
  seam: text,
  repeatedTexture: text,
  brokenLine: text,
  subjectFragment: text,
})
export const names = [
  'irodori_trial_context',
  'irodori_trial_inspect',
  'irodori_trial_preview',
  'irodori_trial_verdict',
]
export const definitions = [
  {
    name: names[0],
    description:
      'Open the frozen trial. Returns source, mask overlay and saved fill at Fit, full native dimensions and repair bounds.',
    inputSchema: obj(owner),
  },
  {
    name: names[1],
    description:
      'Inspect original, mask, fill, or a rendered attempt anywhere in the photograph. box=[x,y,width,height] in native pixels, maximum 900 x 900 at native size. Fit permits larger selection boxes scaled to 768. Inspect the repair and your proposed source areas.',
    inputSchema: obj(
      {
        ...bound,
        version: { enum: ['source', 'mask', 'saved', 'p1', 'p2'] },
        scale: { enum: ['fit', 'native'] },
        box: tuple(4),
      },
      ['requestId', 'frame', 'version', 'scale'],
    ),
  },
  {
    name: names[2],
    description:
      'Render a preview from the saved fill. Use the previous attempt name as parent for your single revision, supplying observations of it. Every proposal is a complete replacement recipe. Returns Fit and a native detail. No Apply.',
    inputSchema: obj(
      {
        ...bound,
        parent: { enum: ['saved', 'p1'] },
        reason: text,
        observations: observation,
        regions: { type: 'array', items: region, minItems: 1, maxItems: 4 },
      },
      ['requestId', 'frame', 'parent', 'reason', 'regions'],
    ),
  },
  {
    name: names[3],
    description:
      'Finish the trial after native inspection. Record your preferred reviewed candidate, keep the saved fill, or reject all repairs. Describe each defect in the result you judged.',
    inputSchema: obj({
      ...bound,
      choice: { enum: ['p1', 'p2', 'saved', 'reject'] },
      judged: { enum: ['p1', 'p2', 'saved'] },
      observations: observation,
      reason: text,
    }),
  },
]

export const markingDefinitions = [
  definitions[0],
  definitions[1],
  {
    name: names[2],
    description:
      'Render the single fixed marking repair from the saved fill using the measured ends. Inspect source and saved at nativeDetail first. No second render.',
    inputSchema: obj({ ...bound, parent: { const: 'saved', type: 'string' }, reason: text }),
  },
  {
    ...definitions[3],
    description:
      'Judge the marking in the nativeDetail box after reviewing p1. Choose p1, saved, or reject. Report unrelated remnants separately.',
    inputSchema: obj({
      ...bound,
      choice: { enum: ['p1', 'saved', 'reject'] },
      judged: { enum: ['p1', 'saved'] },
      observations: observation,
      reason: text,
    }),
  },
]
