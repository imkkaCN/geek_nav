import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApiToken, Note, NoteCategory, Prompt, Skill, SkillFile, Todo, UserHiddenPublic } from '../entities';
import { ContentController } from './content.controller';
import { ContentService } from './content.service';
import { SnapshotsModule } from '../snapshots/snapshots.module';
@Module({
  imports: [TypeOrmModule.forFeature([Prompt, Skill, SkillFile, Note, NoteCategory, ApiToken, Todo, UserHiddenPublic]), SnapshotsModule],
  controllers: [ContentController], providers: [ContentService], exports: [ContentService],
})
export class ContentModule {}
