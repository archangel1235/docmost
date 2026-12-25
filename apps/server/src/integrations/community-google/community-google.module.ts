import { Module } from '@nestjs/common';
import { AuthModule } from '../../core/auth/auth.module';
import { CommunityGoogleController } from './community-google.controller';
import { CommunityGoogleService } from './community-google.service';

@Module({
  imports: [AuthModule],
  controllers: [CommunityGoogleController],
  providers: [CommunityGoogleService],
})
export class CommunityGoogleModule {}
