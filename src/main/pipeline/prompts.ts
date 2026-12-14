import type { AnimName, PetForm, PetProfile } from '../../shared/types'

/**
 * Every prompt used by the generation pipeline lives here so it can be tuned in one place.
 */

export const STYLE_RULES = `STYLE: 16-bit era pixel art, crisp hard-edged square pixels all the same size, no anti-aliasing, no blur,
no gradients, no dithering noise, limited palette of at most 24 flat colours, 1-pixel dark outline
(a darker shade of the fur, not pure black), simple 2-3 tone cel shading with light from the top-left.
Cute, slightly chibi proportions (head about 40% of body height) while keeping the real markings,
colours and breed silhouette faithful to the real animal.`

const CLEAN_BG = `Fully transparent background, no shadow, no ground line, no text, no letters, no numbers,
no border, no frame, no grid lines, no watermark, no other objects.`

// ---------------------------------------------------------------------------------------------
// 1. Describe: vision model turns photos + form into a structured profile
// ---------------------------------------------------------------------------------------------

export function describeInstructions(form: PetForm): string {
  const known = [
    `Species: ${form.species}`,
    form.name && `Name: ${form.name}`,
    form.breed && `Breed (owner says): ${form.breed}`,
    form.age && `Age group: ${form.age}`,
    form.colors && `Coat colours / pattern (owner says): ${form.colors}`,
    form.eyeColor && `Eye colour (owner says): ${form.eyeColor}`,
    form.features && `Distinctive features (owner says): ${form.features}`
  ]
    .filter(Boolean)
    .join('\n')

  return `You are helping a pixel artist draw a faithful game sprite of someone's real pet.
Study the attached photos (they all show the same animal) and the owner's notes below.
Describe ONLY what a sprite artist needs: silhouette, proportions, exact colours and where each one is,
markings and their exact placement (which leg, which side of the face), eye colour, ear and tail shape,
any collar or accessory. Owner notes win when they conflict with an unclear photo.
Give hex colours as your best estimate of the true fur colour under neutral light.
"must_keep" = the 3 to 6 most identifying features that make this pet recognisable to its owner.
"summary" = one dense paragraph (60-110 words) describing the animal for an artist, side view in mind.
Ignore the background, people and other animals in the photos.

OWNER NOTES:
${known}`
}

export const PROFILE_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'species', 'breed', 'body_build', 'coat_length', 'colors', 'markings', 'face',
    'eye_color', 'ears', 'tail', 'accessories', 'must_keep', 'summary'
  ],
  properties: {
    species: { type: 'string' },
    breed: { type: 'string' },
    body_build: { type: 'string', description: 'e.g. slim and long-legged, chunky, round' },
    coat_length: { type: 'string' },
    colors: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'hex', 'where'],
        properties: {
          name: { type: 'string' },
          hex: { type: 'string' },
          where: { type: 'string' }
        }
      }
    },
    markings: { type: 'array', items: { type: 'string' } },
    face: { type: 'string' },
    eye_color: { type: 'string' },
    ears: { type: 'string' },
    tail: { type: 'string' },
    accessories: { type: 'array', items: { type: 'string' } },
    must_keep: { type: 'array', items: { type: 'string' } },
    summary: { type: 'string' }
  }
} as const

/** The text block repeated verbatim in every image prompt (the main consistency lever). */
export function profileText(p: PetProfile): string {
  const colors = p.colors.map((c) => `${c.name} ${c.hex} (${c.where})`).join('; ')
  return [
    `${p.species}, ${p.breed}. ${p.body_build}. ${p.coat_length} coat.`,
    `Colours: ${colors}.`,
    p.markings.length ? `Markings: ${p.markings.join('; ')}.` : '',
    `Face: ${p.face}. Eyes: ${p.eye_color}. Ears: ${p.ears}. Tail: ${p.tail}.`,
    p.accessories.length ? `Wearing: ${p.accessories.join('; ')}.` : '',
    p.summary
  ]
    .filter(Boolean)
    .join('\n')
}

// ---------------------------------------------------------------------------------------------
// 2. Base sprite: photos -> one canonical pixel-art sprite
// ---------------------------------------------------------------------------------------------

export function baseSpritePrompt(p: PetProfile, tweak?: string): string {
  return `Create a single pixel-art game sprite of this exact pet, based on the reference photos.
PET: ${profileText(p)}
${STYLE_RULES}
POSE: standing on all four legs (or its natural standing posture), side view facing RIGHT, tail visible,
neutral relaxed expression, eyes open.
FRAMING: exactly one character, centred, full body visible, feet resting on an invisible horizontal ground line,
the character fills about 60% of the canvas width.
${CLEAN_BG}
Preserve exactly: ${p.must_keep.join('; ')}.${tweak ? `\nOWNER FEEDBACK ON THE PREVIOUS ATTEMPT (apply it): ${tweak}` : ''}`
}

// ---------------------------------------------------------------------------------------------
// 3. Pose sheets: base sprite -> 2x2 grid of 4 animation frames
// ---------------------------------------------------------------------------------------------

export interface PoseDef {
  /** What the 4 frames show, in order. */
  frames: [string, string, string, string]
  fps: number
  loop: boolean
  /** Expected tallest-frame height relative to the standing base sprite. Used to normalise scale. */
  heightRatio: number
}


export const POSES: Record<AnimName, PoseDef> = {
  idle: {
    frames: [
      'standing relaxed, breathing in (body very slightly taller)',
      'standing relaxed, neutral',
      'standing relaxed, breathing out (body very slightly lower), tail tip curls',
      'standing relaxed, eyes blinking (closed)'
    ],
    fps: 4, loop: true, heightRatio: 1.0
  },
  walk: {
    frames: [
      'walking: right front leg and left hind leg stepping forward',
      'walking: legs passing under the body, body slightly raised',
      'walking: left front leg and right hind leg stepping forward',
      'walking: legs passing under the body again, body slightly raised'
    ],
    fps: 8, loop: true, heightRatio: 1.0
  },
  run: {
    frames: [
      'running gallop: all legs gathered under the body, back arched',
      'running gallop: front legs reaching far forward, hind legs pushing off',
      'running gallop: fully stretched in the air, legs extended front and back',
      'running gallop: front paws landing, hind legs swinging forward'
    ],
    fps: 12, loop: true, heightRatio: 0.95
  },
  sit: {
    frames: [
      'sitting upright on its haunches, front legs straight, tail wrapped around paws, side view',
      'same sitting pose, tail tip lifted slightly',
      'same sitting pose, head tilted slightly, tail tip down',
      'same sitting pose, eyes blinking (closed)'
    ],
    fps: 3, loop: true, heightRatio: 1.15
  },
  groom: {
    frames: [
      'sitting, lifting one front paw to its mouth',
      'sitting, licking the raised front paw, eyes closed',
      'sitting, rubbing the paw over its ear and face',
      'sitting, licking the paw again, eyes closed'
    ],
    fps: 5, loop: true, heightRatio: 1.1
  },
  stretch: {
    frames: [
      'standing, starting to lean back',
      'big stretch: front legs stretched far forward low to the ground, rear raised high, tail up',
      'big stretch held, mouth open in a small yawn, eyes closed',
      'back to standing, satisfied expression'
    ],
    fps: 4, loop: false, heightRatio: 1.0
  },
  sleep: {
    frames: [
      'curled up asleep in a round loaf/ball, eyes closed, tail wrapped around the body, breathing in (slightly bigger)',
      'same curled sleeping pose, neutral breath',
      'same curled sleeping pose, breathing out (slightly smaller)',
      'same curled sleeping pose, ear or tail tip twitching'
    ],
    fps: 2, loop: true, heightRatio: 0.65
  },
  jump: {
    frames: [
      'crouching low, ready to jump, hind legs tucked',
      'leaping upward, body stretched diagonally up, front legs reaching up',
      'in mid-air at the top of the jump, legs tucked under the body',
      'landing, front paws reaching down, body angled downward'
    ],
    fps: 8, loop: false, heightRatio: 1.15
  },
  pounce: {
    frames: [
      'crouched low, rear end raised and wiggling, eyes locked forward, hunting',
      'same hunting crouch, rear shifted the other way',
      'pouncing forward through the air, front paws stretched out',
      'landed with both front paws pinning something on the ground'
    ],
    fps: 8, loop: false, heightRatio: 1.0
  },
  held: {
    frames: [
      'dangling as if lifted by the scruff by an invisible hand: body hanging vertically, legs dangling loosely, tail hanging down, seen from the side. Draw ONLY the animal: no hand, no arm, no person',
      'same dangling pose, legs swinging slightly to the left',
      'same dangling pose, legs swinging slightly to the right',
      'same dangling pose, looking a bit grumpy, eyes half closed'
    ],
    fps: 5, loop: true, heightRatio: 1.45
  },
  look_up: {
    frames: [
      'sitting and looking upward at something above, ears perked',
      'same pose, head tilted curiously to one side',
      'same pose, head tilted to the other side',
      'same pose, eyes wide and sparkling with curiosity'
    ],
    fps: 3, loop: true, heightRatio: 1.15
  }
}

/** Species-specific replacements: a dog does not groom like a cat, etc. */
const SPECIES_OVERRIDES: Record<string, Partial<Record<AnimName, PoseDef['frames']>>> = {
  dog: {
    groom: [
      'standing, tail wagging to the left, happy open mouth with tongue out',
      'standing, tail in the middle, tongue out',
      'standing, tail wagging to the right, tongue out',
      'standing, tail in the middle, head tilted happily'
    ],
    held: [
      'dangling as if lifted under the front legs by invisible hands: body hanging vertically, hind legs dangling, tail hanging down. Draw ONLY the animal: no hands, no arms, no person',
      'same dangling pose, hind legs swinging slightly to the left',
      'same dangling pose, hind legs swinging slightly to the right',
      'same dangling pose, licking its nose, looking content'
    ],
    pounce: [
      'play bow: front legs stretched low on the ground, rear high, tail wagging, happy face',
      'same play bow, tail wagging the other way',
      'bounding forward through the air, front paws stretched out, ears flapping',
      'landed with both front paws on the ground, playful face'
    ]
  },
  bird: {
    walk: [
      'hopping: crouching before a small hop',
      'hopping: in the air a little above the ground',
      'hopping: landing, wings slightly open for balance',
      'standing, head bobbing forward'
    ],
    run: [
      'flying low, wings raised up',
      'flying low, wings level',
      'flying low, wings pushed down',
      'flying low, wings level'
    ],
    groom: [
      'preening: beak tucked under one wing',
      'preening: beak combing the wing feathers',
      'fluffing up all feathers, round shape',
      'feathers settled back down, content'
    ],
    sleep: [
      'asleep standing, fluffed up round, head tucked into its back feathers, eyes closed',
      'same, very slightly bigger (breathing in)',
      'same, very slightly smaller (breathing out)',
      'same, one feather ruffling'
    ]
  }
}

export function poseFrames(species: string, pose: AnimName): PoseDef['frames'] {
  const key = species.toLowerCase()
  const override = Object.entries(SPECIES_OVERRIDES).find(([s]) => key.includes(s))?.[1]?.[pose]
  return override ?? POSES[pose].frames
}

export function poseSheetPrompt(p: PetProfile, pose: AnimName, tweak?: string): string {
  const frames = poseFrames(p.species, pose)
  return `Using the reference sprite as the exact character model, draw a 4-frame animation sprite sheet of the SAME character.
PET: ${profileText(p)}
Keep identical to the reference: pixel size, palette, outline colour, proportions, markings, eye colour and overall scale.
${STYLE_RULES}
LAYOUT: a 2x2 grid of 4 equal invisible cells, exactly one frame per cell, ordered left-to-right then top-to-bottom.
Every frame faces RIGHT, uses the same scale as the others, rests on the same baseline at the bottom of its cell,
is centred in its cell, and leaves empty transparent space around it so nothing touches or crosses a cell border.
ANIMATION "${pose.replace("_", " ")}":
  Frame 1 (top-left): ${frames[0]}
  Frame 2 (top-right): ${frames[1]}
  Frame 3 (bottom-left): ${frames[2]}
  Frame 4 (bottom-right): ${frames[3]}
The 4 frames must flow smoothly into each other as an animation with small, consistent changes.
${CLEAN_BG}
Preserve exactly: ${p.must_keep.join('; ')}.${tweak ? `\nOWNER FEEDBACK ON THE PREVIOUS ATTEMPT (apply it): ${tweak}` : ''}`
}
