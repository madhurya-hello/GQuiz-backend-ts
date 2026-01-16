import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Request } from 'express';
import { Injectable, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class RefreshTokenStrategy extends PassportStrategy(
  Strategy,
  'jwt-refresh',
) {
  constructor(config: ConfigService) {
    super({
      // FIX 1: Look for the token in the Body, specifically the 'refreshToken' field
      jwtFromRequest: ExtractJwt.fromBodyField('refreshToken'),

      // Keep the secret (this verifies the signature of the token found in the body)
      secretOrKey: config.get<string>('JWT_REFRESH_SECRET') || '',
      passReqToCallback: true,
    });
  }

  validate(req: Request, payload: any) {
    // FIX 2: Get the raw token from the body to pass it to the service
    const refreshToken = req.body.refreshToken;

    if (!refreshToken) {
      throw new ForbiddenException('Refresh token malformed');
    }

    return { ...payload, refreshToken };
  }
}
