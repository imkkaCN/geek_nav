import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthConfig, PasskeyCredential, SiteMeta, SiteSecret, User } from '../entities';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthConfigService } from './auth-config.service';
import { EmailCodeService } from './email-code.service';
import { GoogleService } from './google.service';
import { GithubService } from './github.service';
import { PasskeyService } from './passkey.service';
import { MailerService } from './mailer.service';
import { OidcService } from './oidc.service';
@Module({
  imports: [TypeOrmModule.forFeature([User, PasskeyCredential, SiteMeta, AuthConfig, SiteSecret])],
  controllers: [AuthController],
  providers: [AuthService, AuthConfigService, EmailCodeService, GoogleService, GithubService, PasskeyService, MailerService, OidcService],
  exports: [AuthService, AuthConfigService],
})
export class AuthModule {}
