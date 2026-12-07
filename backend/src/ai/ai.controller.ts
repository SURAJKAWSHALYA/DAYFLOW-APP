import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { AuthenticatedUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { AiChatDto, CreateAiConversationDto } from './ai.dto';
import { AiService } from './ai.service';

@ApiTags('AI Assistant')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Get('conversations')
  @ApiOperation({ summary: 'List AI assistant conversations for current user' })
  listConversations(@CurrentUser() user: AuthenticatedUser) {
    return this.aiService.listConversations(user.userId);
  }

  @Post('conversations')
  @ApiOperation({ summary: 'Create a new AI assistant conversation' })
  createConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateAiConversationDto,
  ) {
    return this.aiService.createConversation(user.userId, dto.title);
  }

  @Get('conversations/:id')
  @ApiOperation({ summary: 'Get AI conversation history and pending/executed proposals' })
  getConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiService.getConversation(user.userId, id);
  }

  @Delete('conversations/:id')
  @ApiOperation({ summary: 'Delete an AI conversation owned by the current user' })
  deleteConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiService.deleteConversation(user.userId, id);
  }

  @Post('chat')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send a natural-language command or question to DAYFLOW AI Assistant' })
  chat(@CurrentUser() user: AuthenticatedUser, @Body() dto: AiChatDto) {
    return this.aiService.chat(user.userId, user.timezone, dto);
  }

  @Post('chat/stream')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Stream DAYFLOW AI Assistant response via Server-Sent Events (SSE)' })
  async streamChat(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: AiChatDto,
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const result = await this.aiService.chat(
        user.userId,
        user.timezone,
        dto,
        (statusText) => writeEvent('status', { statusText }),
      );

      // Stream response text in readable chunks for responsive UI rendering
      const fullText = result.assistantMessage.content;
      const tokens = fullText.split(/(\s+)/).filter(Boolean);
      const chunkSize = 6;
      for (let i = 0; i < tokens.length; i += chunkSize) {
        const delta = tokens.slice(i, i + chunkSize).join('');
        writeEvent('delta', { delta });
      }

      writeEvent('complete', result);
    } catch (err) {
      writeEvent('error', {
        message: err instanceof Error ? err.message : 'Assistant request failed',
      });
    } finally {
      res.end();
    }
  }

  @Post('proposals/:id/approve')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approve and execute a proposed AI write action' })
  approveProposal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiService.approveProposal(user.userId, user.timezone, id);
  }

  @Post('proposals/:id/reject')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reject/skip a proposed AI write action' })
  rejectProposal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiService.rejectProposal(user.userId, id);
  }

  @Get('audit-logs')
  @ApiOperation({ summary: 'Get recent AI tool execution audit logs for current user' })
  getAuditLogs(@CurrentUser() user: AuthenticatedUser) {
    return this.aiService.getAuditLogs(user.userId);
  }
}
