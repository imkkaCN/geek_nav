import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User, UserAvatar, UserFeature } from '../entities';
import { UsersController } from './users.controller';
import { FeaturesService } from './features.service';
import { AvatarService } from './avatar';

@Module({
  imports: [TypeOrmModule.forFeature([User, UserFeature, UserAvatar])],
  controllers: [UsersController],
  providers: [FeaturesService, AvatarService],
  exports: [FeaturesService, AvatarService],
})
export class UsersModule {}
