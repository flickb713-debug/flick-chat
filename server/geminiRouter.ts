import express, { type NextFunction, type Request, type Response } from 'express';
import {
  ALLOWED_GEMINI_MODELS,
  classifyGeminiError,
  generateGeminiResponse,
  resolveConfiguredGeminiModel,
} from './geminiService.ts';

export function createGeminiRouter(deps: {
  authMiddleware: (req: Request, res: Response, next: NextFunction) => void | Promise<void>;
}) {
  const router = express.Router();
  router.use(deps.authMiddleware);

  // Publicly safe metadata: never exposes API key or secrets
  router.get('/models', (_req: Request, res: Response) => {
    const active = resolveConfiguredGeminiModel();
    const configured = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY'
    );
    res.json({
      configured,
      defaultModel: active.model,
      supportedModels: ALLOWED_GEMINI_MODELS,
    });
  });

  router.post('/generate', async (req: Request, res: Response) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
    const systemInstruction =
      typeof req.body?.systemInstruction === 'string'
        ? req.body.systemInstruction.trim().slice(0, 2000)
        : undefined;
    const model = typeof req.body?.model === 'string' ? req.body.model : undefined;
    const history = Array.isArray(req.body?.history) ? req.body.history : undefined;

    try {
      const result = await generateGeminiResponse({
        prompt,
        systemInstruction,
        model,
        history,
      });
      res.json(result);
    } catch (err) {
      const typed = err as { statusCode?: number; code?: string; message?: string };
      if (typed?.statusCode === 503 || typed?.statusCode === 400) {
        res.status(typed.statusCode).json({
          error: typed.message || 'Gemini request failed.',
          code: typed.code || 'GEMINI_ERROR',
        });
        return;
      }
      const info = classifyGeminiError(err);
      res.status(info.status).json({
        error: info.message,
        code: info.code,
      });
    }
  });

  return router;
}
