import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApiToken, Note, NoteCategory, Prompt, Skill, SkillFile, Todo, UserHiddenPublic } from '../entities';
import { ContentController } from './content.controller';
import { ContentService } from './content.service';
import { SnapshotsModule } from '../snapshots/snapshots.module';
import { NezhaModule } from '../nezha/nezha.module';
import { TodoReminderService } from './todo-reminder.service';
@Module({
  imports: [TypeOrmModule.forFeature([Prompt, Skill, SkillFile, Note, NoteCategory, ApiToken, Todo, UserHiddenPublic]), SnapshotsModule, NezhaModule],
  controllers: [ContentController], providers: [ContentService, TodoReminderService], exports: [ContentService],
})
export class ContentModule {}
