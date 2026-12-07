import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_DAILY_FOCUS_TARGET_MINUTES,
  DEFAULT_MORNING_SUMMARY_TIME,
  DEFAULT_PLANNING_TIME,
  DEFAULT_TIMEZONE,
} from '../shared';
import { PrismaService } from '../prisma/prisma.service';
import {
  ForgotPasswordDto,
  LoginDto,
  RefreshTokenDto,
  RegisterDto,
  ResetPasswordDto,
} from './auth.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const timezone = dto.timezone?.trim() || DEFAULT_TIMEZONE;

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          passwordHash,
          displayName: dto.displayName.trim(),
          timezone,
        },
      });

      const preferences = await tx.userPreference.create({
        data: {
          userId: created.id,
          dailyFocusTarget: DEFAULT_DAILY_FOCUS_TARGET_MINUTES,
        },
      });

      const notificationPreferences = await tx.notificationPreference.create({
        data: {
          userId: created.id,
          planningTime: DEFAULT_PLANNING_TIME,
          morningSummaryTime: DEFAULT_MORNING_SUMMARY_TIME,
        },
      });

      await tx.category.createMany({
        data: DEFAULT_CATEGORIES.map((c) => ({
          userId: created.id,
          name: c.name,
          color: c.color,
          icon: c.icon,
          isDefault: true,
        })),
      });

      return { ...created, preferences, notificationPreferences };
    });

    const tokens = await this.issueTokens(user.id, user.email);
    return {
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        timezone: user.timezone,
        preferences: user.preferences,
        notificationPreferences: user.notificationPreferences,
      },
    };
  }

  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        preferences: true,
        notificationPreferences: true,
      },
    });
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const valid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const tokens = await this.issueTokens(user.id, user.email);
    return {
      ...tokens,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        timezone: user.timezone,
        preferences: user.preferences,
        notificationPreferences: user.notificationPreferences,
      },
    };
  }

  async refresh(dto: RefreshTokenDto) {
    try {
      const refreshSecret = this.getRequiredSecret('JWT_REFRESH_SECRET');
      const payload = await this.jwtService.verifyAsync<{ sub: string; email: string }>(
        dto.refreshToken,
        { secret: refreshSecret },
      );

      const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
      if (!user || !user.refreshTokenHash) {
        throw new UnauthorizedException('Refresh session invalid');
      }

      const tokenValid = user.refreshTokenHash.startsWith('$2')
        ? await bcrypt.compare(dto.refreshToken, user.refreshTokenHash)
        : this.verifySha256Token(dto.refreshToken, user.refreshTokenHash);
      if (!tokenValid) {
        throw new UnauthorizedException('Refresh token revoked');
      }

      return this.issueTokens(user.id, user.email);
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
  }

  async logout(userId: string) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { refreshTokenHash: null },
    });
    return { success: true };
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      // Do not leak user existence
      return { message: 'If an account exists, a reset token has been generated.' };
    }

    const rawToken = crypto.randomBytes(24).toString('hex');
    const resetTokenHash = await bcrypt.hash(rawToken, 10);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

    await this.prisma.user.update({
      where: { id: user.id },
      data: { resetTokenHash, resetTokenExpiresAt: expiresAt },
    });

    // In production, send via email provider; only expose dev token when explicitly enabled in development
    const allowDevResetToken =
      this.configService.get<string>('NODE_ENV') === 'development' &&
      this.configService.get<string>('ENABLE_DEV_RESET_TOKEN') === 'true';
    return {
      message: 'If an account exists, a reset token has been generated.',
      ...(allowDevResetToken ? { devResetToken: rawToken } : {}),
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (
      !user ||
      !user.resetTokenHash ||
      !user.resetTokenExpiresAt ||
      user.resetTokenExpiresAt.getTime() < Date.now()
    ) {
      throw new BadRequestException('Invalid or expired reset token');
    }

    const valid = await bcrypt.compare(dto.token, user.resetTokenHash);
    if (!valid) {
      throw new BadRequestException('Invalid or expired reset token');
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, 10);
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        resetTokenHash: null,
        resetTokenExpiresAt: null,
        refreshTokenHash: null,
      },
    });

    return { success: true };
  }

  async requestEmailVerification(emailRaw: string) {
    const email = emailRaw.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      return { message: 'If an account exists, a verification link has been prepared.' };
    }

    const token = await this.jwtService.signAsync(
      { sub: user.id, email: user.email, purpose: 'email_verify' },
      { secret: this.getRequiredSecret('JWT_ACCESS_SECRET'), expiresIn: '24h' },
    );

    const allowDevToken =
      this.configService.get<string>('NODE_ENV') === 'development' &&
      this.configService.get<string>('ENABLE_DEV_RESET_TOKEN') === 'true';

    return {
      message: 'If an account exists, a verification link has been prepared.',
      ...(allowDevToken ? { devVerificationToken: token } : {}),
    };
  }

  async verifyEmail(token: string) {
    try {
      const payload = await this.jwtService.verifyAsync<{
        sub: string;
        email: string;
        purpose?: string;
      }>(token, { secret: this.getRequiredSecret('JWT_ACCESS_SECRET') });

      if (payload.purpose !== 'email_verify') {
        throw new BadRequestException('Invalid verification token');
      }

      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, email: true },
      });
      if (!user || user.email !== payload.email) {
        throw new BadRequestException('Invalid verification token');
      }

      return { verified: true, email: user.email };
    } catch {
      throw new BadRequestException('Invalid or expired verification token');
    }
  }

  async getSessionInfo(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        timezone: true,
        refreshTokenHash: true,
        updatedAt: true,
      },
    });
    if (!user) {
      throw new UnauthorizedException('User session not found');
    }
    return {
      userId: user.id,
      email: user.email,
      timezone: user.timezone,
      hasActiveRefreshSession: Boolean(user.refreshTokenHash),
      accessTokenExpiresIn:
        this.configService.get<string>('JWT_ACCESS_EXPIRES_IN') || '15m',
      refreshTokenExpiresIn:
        this.configService.get<string>('JWT_REFRESH_EXPIRES_IN') || '7d',
      lastUpdatedAt: user.updatedAt,
    };
  }

  getOAuthProviders() {
    const providers: Array<{ id: string; name: string }> = [];
    if (
      this.configService.get<string>('GOOGLE_CLIENT_ID') &&
      this.configService.get<string>('GOOGLE_CLIENT_SECRET')
    ) {
      providers.push({ id: 'google', name: 'Google' });
    }
    if (
      this.configService.get<string>('GITHUB_CLIENT_ID') &&
      this.configService.get<string>('GITHUB_CLIENT_SECRET')
    ) {
      providers.push({ id: 'github', name: 'GitHub' });
    }
    return { providers };
  }

  async issueDemoSession(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { preferences: true, notificationPreferences: true },
    });
    if (!user) {
      throw new UnauthorizedException('Demo user not found');
    }
    const tokens = await this.issueTokens(user.id, user.email);
    const { passwordHash: _pw, refreshTokenHash: _rt, resetTokenHash: _rst, ...safeUser } = user;
    return { ...tokens, user: safeUser };
  }

  private hashRefreshToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private verifySha256Token(token: string, expectedHash: string): boolean {
    const actual = Buffer.from(this.hashRefreshToken(token), 'hex');
    const expected = Buffer.from(expectedHash, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  }

  private getRequiredSecret(key: 'JWT_ACCESS_SECRET' | 'JWT_REFRESH_SECRET'): string {
    const value = this.configService.get<string>(key)?.trim();
    if (!value) {
      throw new Error(`Missing required configuration: ${key}`);
    }
    return value;
  }

  private async issueTokens(userId: string, email: string) {
    const accessSecret = this.getRequiredSecret('JWT_ACCESS_SECRET');
    const refreshSecret = this.getRequiredSecret('JWT_REFRESH_SECRET');

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(
        { sub: userId, email },
        {
          secret: accessSecret,
          expiresIn: this.configService.get<string>('JWT_ACCESS_EXPIRES_IN') || '15m',
        },
      ),
      this.jwtService.signAsync(
        { sub: userId, email },
        {
          secret: refreshSecret,
          expiresIn: this.configService.get<string>('JWT_REFRESH_EXPIRES_IN') || '7d',
        },
      ),
    ]);

    const refreshTokenHash = this.hashRefreshToken(refreshToken);
    await this.prisma.user.update({
      where: { id: userId },
      data: { refreshTokenHash },
    });

    return { accessToken, refreshToken };
  }
}
