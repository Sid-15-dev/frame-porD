import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/ai/analyze-background', async (req, res) => {
    try {
      const { imageBase64, mimeType } = req.body ?? {};

      if (typeof imageBase64 !== 'string' || imageBase64.length < 16) {
        return res.status(400).json({ error: 'Missing or invalid image data.' });
      }
      if (imageBase64.length > 10_000_000) {
        return res.status(413).json({ error: 'Image payload is too large to analyze. Please use an image under 6 MB.' });
      }

      const normalizedMime =
        typeof mimeType === 'string' && ALLOWED_IMAGE_MIME.has(mimeType.toLowerCase())
          ? mimeType.toLowerCase()
          : 'image/png';

      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server. Add your key in Settings > Secrets or use Manual Cutout mode.',
        });
      }

      const prompt = [
        'Analyze this image for precise background removal and foreground cutout extraction.',
        'Identify the primary foreground subject(s), the background color(s), enclosed background holes (such as gaps inside handles, headphone arches, branches, or between limbs), and a tight bounding box around the subject.',
        'All coordinates must be integers in normalized 0..1000 image space where (0,0) is top-left and (1000,1000) is bottom-right.',
        'Provide:',
        '- subjectName: short plain-English description (2-5 words)',
        '- backgroundDescription: short description of the background (2-6 words)',
        '- backgroundHexColors: 1 to 6 representative hex colors (#RRGGBB) sampled from the background (corners, edges, gradient stops)',
        '- subjectBox: tight bounding box { ymin, xmin, ymax, xmax } in 0..1000',
        '- interiorHoles: 0 to 8 normalized { x, y } points inside enclosed background gaps surrounded by the subject',
        '- isUniformBackground: true if the background is a smooth studio backdrop, solid color, or subtle gradient',
        '- recommendedTolerance: integer between 10 and 55 for perceptual background color flood-fill',
        '- recommendedFeather: integer between 0 and 4 for edge softening',
        '- strategy: "studio-matte" for clean uniform backdrops, "flood" for moderate backgrounds, or "color-and-box" for complex/busy backgrounds',
        '- edgeTip: 1 concise helpful sentence giving practical refinement advice for this specific photo',
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          {
            type: 'image',
            mime_type: normalizedMime,
            data: imageBase64,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              subjectName: { type: 'string' },
              backgroundDescription: { type: 'string' },
              backgroundHexColors: {
                type: 'array',
                items: { type: 'string' },
              },
              subjectBox: {
                type: 'object',
                properties: {
                  ymin: { type: 'integer' },
                  xmin: { type: 'integer' },
                  ymax: { type: 'integer' },
                  xmax: { type: 'integer' },
                },
                required: ['ymin', 'xmin', 'ymax', 'xmax'],
              },
              interiorHoles: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    x: { type: 'integer' },
                    y: { type: 'integer' },
                  },
                  required: ['x', 'y'],
                },
              },
              isUniformBackground: { type: 'boolean' },
              recommendedTolerance: { type: 'integer' },
              recommendedFeather: { type: 'integer' },
              strategy: {
                type: 'string',
                enum: ['studio-matte', 'flood', 'color-and-box'],
              },
              edgeTip: { type: 'string' },
            },
            required: [
              'subjectName',
              'backgroundDescription',
              'backgroundHexColors',
              'subjectBox',
              'interiorHoles',
              'isUniformBackground',
              'recommendedTolerance',
              'recommendedFeather',
              'strategy',
              'edgeTip',
            ],
          },
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return res.status(502).json({
          error: 'The AI analyzer returned an empty response. Please try again or use Manual Cutout mode.',
        });
      }

      const parsed = JSON.parse(rawText);

      // Sanitize & clamp returned bounds safely
      const clampedBox = {
        ymin: Math.max(0, Math.min(990, Number(parsed.subjectBox?.ymin) || 0)),
        xmin: Math.max(0, Math.min(990, Number(parsed.subjectBox?.xmin) || 0)),
        ymax: Math.max(10, Math.min(1000, Number(parsed.subjectBox?.ymax) || 1000)),
        xmax: Math.max(10, Math.min(1000, Number(parsed.subjectBox?.xmax) || 1000)),
      };

      const safeColors = Array.isArray(parsed.backgroundHexColors)
        ? parsed.backgroundHexColors
            .filter((c: unknown): c is string => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c))
            .slice(0, 6)
        : [];

      const safeHoles = Array.isArray(parsed.interiorHoles)
        ? parsed.interiorHoles
            .slice(0, 8)
            .map((h: { x?: unknown; y?: unknown }) => ({
              x: Math.max(1, Math.min(999, Number(h?.x) || 500)),
              y: Math.max(1, Math.min(999, Number(h?.y) || 500)),
            }))
        : [];

      return res.json({
        subjectName: String(parsed.subjectName || 'Foreground subject').slice(0, 80),
        backgroundDescription: String(parsed.backgroundDescription || 'Image background').slice(0, 80),
        backgroundHexColors: safeColors,
        subjectBox: clampedBox,
        interiorHoles: safeHoles,
        isUniformBackground: Boolean(parsed.isUniformBackground),
        recommendedTolerance: Math.max(8, Math.min(65, Math.round(Number(parsed.recommendedTolerance) || 26))),
        recommendedFeather: Math.max(0, Math.min(6, Math.round(Number(parsed.recommendedFeather) || 2))),
        strategy: ['studio-matte', 'flood', 'color-and-box'].includes(parsed.strategy)
          ? parsed.strategy
          : 'flood',
        edgeTip: String(parsed.edgeTip || 'Use the Magic Wand to clear any remaining enclosed background gaps.').slice(0, 220),
      });
    } catch (error: unknown) {
      const err = error as { status?: number; message?: string };
      const message = err?.message || 'Unexpected server error while analyzing image.';
      console.error('[AI background analysis error]:', message);

      if (err?.status === 429 || message.includes('RESOURCE_EXHAUSTED')) {
        return res.status(429).json({
          error: 'AI analysis quota reached right now. Please wait a moment or use Manual Cutout mode.',
        });
      }
      if (err?.status === 400 || err?.status === 403 || message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
        return res.status(502).json({
          error: 'Please check your Gemini API key in Settings > Secrets. You can still use Manual Cutout mode below.',
        });
      }

      return res.status(500).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Dropframe server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
