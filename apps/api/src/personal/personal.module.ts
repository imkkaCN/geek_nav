import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NavItem, SiteMeta, UserClick, UserPin, UserPref, UserRecent, UserWallpaper } from '../entities';
import { PersonalController } from './personal.controller';
import { PersonalService } from './personal.service';

@Module({
  imports: [TypeOrmModule.forFeature([UserPref, UserPin, UserRecent, UserClick, SiteMeta, UserWallpaper, NavItem])],
  controllers: [PersonalController],
  providers: [PersonalService],
  exports: [PersonalService],
})
export class PersonalModule {}
