import { Module } from '@nestjs/common';
import { NativeAiController } from './native-ai.controller';
import { NativeAiHistory } from './native-ai.history';
import { NativeAiProvider } from './native-ai.provider';
import { NativeAiService } from './native-ai.service';
import { SearchModule } from '../../core/search/search.module';
import { PageAccessModule } from '../../core/page/page-access/page-access.module';
import { CaslModule } from '../../core/casl/casl.module';

@Module({
  imports: [SearchModule, PageAccessModule, CaslModule],
  controllers: [NativeAiController],
  providers: [NativeAiProvider, NativeAiHistory, NativeAiService],
})
export class NativeAiModule {}
