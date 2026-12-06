import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, unknown> = {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
    };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        body = { statusCode: status, message: res };
      } else if (res && typeof res === 'object') {
        body = { statusCode: status, ...(res as Record<string, unknown>) };
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        status = HttpStatus.CONFLICT;
        body = {
          statusCode: status,
          code: 'DUPLICATE_RECORD',
          message: 'A record with this unique value already exists',
        };
      } else if (exception.code === 'P2025') {
        status = HttpStatus.NOT_FOUND;
        body = {
          statusCode: status,
          code: 'RECORD_NOT_FOUND',
          message: 'Requested record was not found',
        };
      } else if (exception.code === 'P2003') {
        status = HttpStatus.BAD_REQUEST;
        body = {
          statusCode: status,
          code: 'INVALID_RELATION',
          message: 'Referenced related record does not exist',
        };
      } else {
        status = HttpStatus.BAD_REQUEST;
        body = {
          statusCode: status,
          code: 'DATABASE_CONSTRAINT_ERROR',
          message: 'Database constraint violation',
        };
      }
    } else if (exception instanceof RangeError) {
      status = HttpStatus.BAD_REQUEST;
      body = {
        statusCode: status,
        message: 'Invalid range or timezone parameter',
      };
    }

    const method = request?.method ?? 'UNKNOWN';
    const path = request?.url?.split('?')[0] ?? 'UNKNOWN';
    if (status >= 500) {
      const safeMsg = exception instanceof Error ? exception.message : 'Unexpected error';
      this.logger.error(`${method} ${path} -> ${status}: ${safeMsg}`);
    } else if (status >= 400) {
      this.logger.warn(`${method} ${path} -> ${status}`);
    }

    response.status(status).json({
      ...body,
      timestamp: new Date().toISOString(),
      path,
    });
  }
}
