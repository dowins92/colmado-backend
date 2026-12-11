import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../auth/jwt.strategy';
import { BusinessesService } from './businesses.service';
import { LinkBusinessDto } from './dto/link-business.dto';

@ApiTags('Negocios')
@ApiBearerAuth()
@Controller('businesses')
export class BusinessesController {
  constructor(private readonly businesses: BusinessesService) {}

  @Post('link')
  @ApiOperation({ summary: 'Enlazar un negocio de Colmado con esta cuenta (desde la app de la dueña)' })
  link(@Req() req: AuthRequest, @Body() dto: LinkBusinessDto) {
    return this.businesses.link(req.user.id, dto);
  }

  @Get()
  @ApiOperation({ summary: 'Negocios de la cuenta' })
  list(@Req() req: AuthRequest) {
    return this.businesses.list(req.user.id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Negocio y sus equipos' })
  detail(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.businesses.detail(req.user.id, id);
  }
}
