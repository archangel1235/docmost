import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { NativeAiController } from './native-ai.controller';
import { NativeAiLegacyController } from './native-ai-legacy.controller';
import { NativeAiLegacyBodyFilter } from './native-ai-exception.filter';
import { NativeAiOriginGuard } from './native-ai-origin';
import { NativeAiHistory } from './native-ai.history';
import { NativeAiProvider } from './native-ai.provider';
import { NativeAiService } from './native-ai.service';
import { SearchModule } from '../../core/search/search.module';
import { PageAccessModule } from '../../core/page/page-access/page-access.module';
import { CaslModule } from '../../core/casl/casl.module';

@Module({
  imports: [SearchModule, PageAccessModule, CaslModule],
  controllers: [NativeAiController, NativeAiLegacyController],
  providers: [
    NativeAiProvider,
    NativeAiHistory,
    NativeAiService,
    NativeAiOriginGuard,
    { provide: APP_FILTER, useClass: NativeAiLegacyBodyFilter },
  ],
})
export class NativeAiModule {}
