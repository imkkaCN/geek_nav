import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApiToken, Note, NoteCategory, Prompt, Skill, Todo, UserHiddenPublic } from '../entities';
import { ContentController } from './content.controller';
import { ContentService } from './content.service';
@Module({
  imports: [TypeOrmModule.forFeature([Prompt, Skill, Note, NoteCategory, ApiToken, Todo, UserHiddenPublic])],
  controllers: [ContentController], providers: [ContentService],
})
export class ContentModule {}
