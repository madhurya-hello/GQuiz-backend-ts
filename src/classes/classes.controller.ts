import { Controller, Post, Body, UseGuards, Req, Param, Get } from '@nestjs/common';
import { ClassesService } from './classes.service';
import { CreateClassDto } from './dto/create-class.dto';
import { AuthGuard } from '@nestjs/passport'; 
import { AnnouncementsService } from '../announcements/announcements.service';

@Controller('class')
export class ClassesController {
  constructor(
    private readonly classesService: ClassesService,
    private readonly announcementsService: AnnouncementsService 
  ) {}

  @Post('create')
  @UseGuards(AuthGuard('jwt')) 
  create(@Body() createClassDto: CreateClassDto, @Req() req: any) {
    const userId = req.user.sub;
    return this.classesService.create(createClassDto, userId); 
  }

  @Post(':class_id/requests/make')
  @UseGuards(AuthGuard('jwt'))
  async makeRequest(
    @Param('class_id') classId: number,
    @Req() req: any,
  ) {
    const userId = req.user.sub;
    return this.classesService.requestToJoin(+classId, userId);
  }

  @Get(':class_id/requests')
  @UseGuards(AuthGuard('jwt'))
  async getRequests(@Param('class_id') classId: number) {
    return this.classesService.getPendingRequests(+classId);
  }

  @Post(':class_id/requests/decide')
  @UseGuards(AuthGuard('jwt'))
  async decideRequest(
    @Param('class_id') classId: number,
    @Body() body: { user_id?: number; action: 'accept' | 'reject' | 'accept_all' },
  ) {
    return this.classesService.decideRequest(+classId, body);
  }

  @Get(':class_id/members')
  @UseGuards(AuthGuard('jwt'))
  async getMembers(@Param('class_id') classId: number) {
    return this.classesService.getMembers(+classId);
  }

  @Post(':class_id/member_action')
  @UseGuards(AuthGuard('jwt'))
  async manageMember(
    @Param('class_id') classId: number,
    @Body() body: { user_id: number; action: 'promote' | 'demote' | 'kick' },
  ) {
    return this.classesService.manageMember(+classId, body);
  }

  @Get(':class_id/announcements')
  @UseGuards(AuthGuard('jwt'))
  async getClassAnnouncements(
    @Param('class_id') classId: number, 
    @Req() req: any
  ) {
    const userId = req.user.sub;
    return this.announcementsService.findAllPublished(+classId, userId);
  }
}