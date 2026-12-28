import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Folder, FolderItem, NavGroup, NavItem, UserHiddenPublic } from '../entities';
import { NavController } from './nav.controller';
import { NavService } from './nav.service';
import { SnapshotsModule } from '../snapshots/snapshots.module';
@Module({ imports: [TypeOrmModule.forFeature([NavGroup, NavItem, Folder, FolderItem, UserHiddenPublic]), SnapshotsModule],
  controllers: [NavController], providers: [NavService], exports: [NavService] })
export class NavModule {}
