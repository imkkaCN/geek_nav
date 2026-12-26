import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PasskeyCredential, SiteMeta, User } from '../entities';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { EmailCodeService } from './email-code.service';
import { GoogleService } from './google.service';
import { GithubService } from './github.service';
import { PasskeyService } from './passkey.service';
import { MailerService } from './mailer.service';
import { OidcService } from './oidc.service';
@Module({
  imports: [TypeOrmModule.forFeature([User, PasskeyCredential, SiteMeta])],
  controllers: [AuthController],
  providers: [AuthService, EmailCodeService, GoogleService, GithubService, PasskeyService, MailerService, OidcService],
  exports: [AuthService],
})
export class AuthModule {}
