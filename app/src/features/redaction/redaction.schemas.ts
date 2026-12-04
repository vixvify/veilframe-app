import { z } from "zod";

export const regionKindSchema = z.enum(["face", "plate", "object"]);
export const analysisModeSchema = z.enum(["faces", "objects", "plates", "mixed"]);
export const blurScaleLimits = { min: 25, max: 300, original: 100 } as const;

const unit = z.number().min(0).max(1);
const seconds = z.number().nonnegative();
const scale = z.number().min(blurScaleLimits.min).max(blurScaleLimits.max).nullish();

export const regionBoxSchema = z.object({
  x: unit,
  y: unit,
  width: unit.positive(),
  height: unit.positive(),
}).refine((box) => box.x + box.width <= 1.000001 && box.y + box.height <= 1.000001);

export const blurRegionSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  kind: regionKindSchema,
  detectedKind: regionKindSchema.optional(),
  enabled: z.boolean(),
  strength: z.number().min(0).max(100),
  padding: z.number().min(0).max(100).optional(),
  width_scale: scale,
  height_scale: scale,
  start: seconds,
  end: seconds,
  keyframes: z.array(z.object({ time: seconds, box: regionBoxSchema })).min(1),
}).refine(({ start, end, keyframes }) =>
  end > start && keyframes.every((frame, index) => index === 0 || frame.time > keyframes[index - 1].time),
);

export const modelWarningsSchema = z.partialRecord(regionKindSchema, z.string());
export const jobReferenceSchema = z.object({ id: z.string().min(1) });
export const jobStatusSchema = z.object({
  phase: z.enum(["ready", "detecting", "review", "exporting", "complete", "failed"]),
  progress: z.number().min(0).max(100),
  regions: z.array(blurRegionSchema),
  unavailable_models: modelWarningsSchema.optional(),
  error: z.string().nullable(),
});

export type AnalysisMode = z.infer<typeof analysisModeSchema>;
export type RegionKind = z.infer<typeof regionKindSchema>;
export type RegionBox = z.infer<typeof regionBoxSchema>;
export type BlurRegion = z.infer<typeof blurRegionSchema>;
export type ModelWarnings = z.infer<typeof modelWarningsSchema>;
