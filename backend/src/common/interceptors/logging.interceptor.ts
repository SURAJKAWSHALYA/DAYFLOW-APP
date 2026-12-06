import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { Request, Response } from 'express';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest<Request & { user?: { userId?: string } }>();
    const res = context.switchToHttp().getResponse<Response>();
    const startedAt = Date.now();
    const method = req.method;
    const path = req.originalUrl?.split('?')[0] ?? req.url?.split('?')[0] ?? '/';

    return next.handle().pipe(
      tap(() => {
        const durationMs = Date.now() - startedAt;
        const userId = req.user?.userId ?? 'anon';
        this.logger.log(`${method} ${path} ${res.statusCode} ${durationMs}ms user=${userId}`);
      }),
    );
  }
}
