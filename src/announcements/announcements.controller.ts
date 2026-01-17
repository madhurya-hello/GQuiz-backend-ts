import { Controller, Post, Body, UseGuards, Req, Param, Get, Patch, Delete } from '@nestjs/common';
import { AnnouncementsService } from './announcements.service';
import { CreateAnnouncementDto } from './dto/create-announcement.dto';
import { AnnouncementState } from './entities/announcement.entity';
import { AuthGuard } from '@nestjs/passport'; 

@Controller('announcements')
export class AnnouncementsController {
  constructor(private readonly announcementsService: AnnouncementsService) {}

  @Post('create')
  @UseGuards(AuthGuard('jwt')) 
  create(@Body() createDto: CreateAnnouncementDto, @Req() req: any) {
    const userId = req.user.sub; 
    return this.announcementsService.create(createDto, userId);
  }

  @Post(':announcement_id/upload')
  @UseGuards(AuthGuard('jwt'))
  async uploadMaterials(
    @Param('announcement_id') announcementId: number,
    @Body('materials') materials: any[],
  ) {
    return this.announcementsService.updateMaterials(+announcementId, materials);
  }

  @Post(':announcement_id/submit')
  @UseGuards(AuthGuard('jwt')) 
  async submitAssignment(
    @Param('announcement_id') announcementId: number, 
    @Body('uploaded') uploaded: any[],
    @Req() req: any
  ) {
    const userId = req.user.sub; 
    return this.announcementsService.submitAssignment(userId, +announcementId, uploaded);
  }

  @Get(':announcement_id/submissions')
  @UseGuards(AuthGuard('jwt'))
  async getSubmissions(
    @Param('announcement_id') announcementId: number
  ) {
    return this.announcementsService.findAllSubmissions(+announcementId);
  }

  @Patch(':announcement_id/:user_id/submissions/grade')
  @UseGuards(AuthGuard('jwt'))
  async gradeSubmission(
    @Param('announcement_id') announcementId: number,
    @Param('user_id') userId: number,
    @Body('grade') grade: number,
  ) {
    return this.announcementsService.gradeSubmission(+announcementId, +userId, grade);
  }

  @Patch(':announcement_id/visibility')
  @UseGuards(AuthGuard('jwt'))
  async updateVisibility(
    @Param('announcement_id') announcementId: number,
    @Body() body: { state: AnnouncementState; schedule_time?: string }, 
  ) {
    return this.announcementsService.updateVisibility(
      +announcementId, 
      body.state, 
      body.schedule_time
    );
  }

  @Get(':class_id/pending')
  @UseGuards(AuthGuard('jwt'))
  async getPendingAnnouncements(@Param('class_id') classId: number) {
    return this.announcementsService.findPending(+classId);
  }

  @Delete(':announcement_id/delete')
  @UseGuards(AuthGuard('jwt'))
  async remove(@Param('announcement_id') announcementId: number) {
    return this.announcementsService.remove(+announcementId);
  }
  
  @Patch(':announcement_id/update_info')
  @UseGuards(AuthGuard('jwt'))
  async updateInfo(
    @Param('announcement_id') announcementId: number,
    @Body() body: { 
      title?: string; 
      description?: string; 
      total_marks?: number; 
      due_at?: string 
    },
  ) {
    return this.announcementsService.updateInfo(+announcementId, body);
  }
}