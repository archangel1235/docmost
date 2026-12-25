import { Module } from '@nestjs/common';
import { AuthModule } from '../../core/auth/auth.module';
import { CommunityEnrollmentController } from './community-enrollment.controller';
import { CommunityEnrollmentService } from './community-enrollment.service';
import { CommunityGoogleController } from './community-google.controller';
import { CommunityGoogleService } from './community-google.service';

@Module({
  imports: [AuthModule],
  controllers: [CommunityGoogleController, CommunityEnrollmentController],
  providers: [CommunityGoogleService, CommunityEnrollmentService],
  exports: [CommunityEnrollmentService],
})
export class CommunityGoogleModule {}
