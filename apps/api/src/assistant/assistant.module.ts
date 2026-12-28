import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiModelConfig, AiPendingAction } from '../entities';
import { ContentModule } from '../content/content.module';
import { NavModule } from '../nav/nav.module';
import { SnapshotsModule } from '../snapshots/snapshots.module';
import { AssistantController } from './assistant.controller';
import { AssistantService } from './assistant.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([AiModelConfig, AiPendingAction]),
    ContentModule, NavModule, SnapshotsModule,
  ],
  controllers: [AssistantController],
  providers: [AssistantService],
})
export class AssistantModule {}
