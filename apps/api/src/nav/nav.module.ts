import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Folder, FolderItem, NavGroup, NavItem, UserHiddenPublic } from '../entities';
import { NavController } from './nav.controller';
import { NavService } from './nav.service';
@Module({ imports: [TypeOrmModule.forFeature([NavGroup, NavItem, Folder, FolderItem, UserHiddenPublic])],
  controllers: [NavController], providers: [NavService] })
export class NavModule {}
