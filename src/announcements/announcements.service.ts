import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { Announcement, AnnouncementState } from './entities/announcement.entity';
import { AnnouncementSubmission } from './entities/announcement-submission.entity';
import { CreateAnnouncementDto } from './dto/create-announcement.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { UserProfile } from '../users/entities/user-profile.entity';
import { ClassMember, MemberStatus } from '../classes/entities/class-member.entity';

@Injectable()
export class AnnouncementsService {
  constructor(
    @InjectRepository(Announcement) private repo: Repository<Announcement>,
    @InjectRepository(AnnouncementSubmission) private submissionRepo: Repository<AnnouncementSubmission>,
    @InjectRepository(UserProfile) private profileRepo: Repository<UserProfile>,
    @InjectRepository(ClassMember) private memberRepo: Repository<ClassMember>,
    private notificationsService: NotificationsService,
  ) {}

  async create(dto: CreateAnnouncementDto, userId: number) {
    const newAnnouncement = new Announcement();
    
    newAnnouncement.class_id = +dto.class_id; 
    newAnnouncement.user_id = userId;
    newAnnouncement.quiz_id = dto.quiz_id ? +dto.quiz_id : null;
    newAnnouncement.type = dto.type;
    newAnnouncement.state = dto.state;
    newAnnouncement.title = dto.title;
    newAnnouncement.description = dto.description;
    newAnnouncement.materials = dto.materials;
    newAnnouncement.total_marks = dto.total_marks ? +dto.total_marks : null;
    newAnnouncement.due_at = dto.due_date ? new Date(dto.due_date) : null;
    newAnnouncement.scheduled_at = dto.schedule_time ? new Date(dto.schedule_time) : null;

    const savedAnnouncement = await this.repo.save(newAnnouncement);

    // NOTIFICATION LOGIC
    // 1. Get Sender 
    const senderProfile = await this.profileRepo.findOne({ where: { user_id: userId } });
    const senderName = senderProfile ? `${senderProfile.firstName} ${senderProfile.lastName}` : 'Instructor';
    const senderPhoto = senderProfile?.profilePhotoUrl || null;

    // 2. Get Receivers
    const members = await this.memberRepo.find({
      where: { 
        class_id: +dto.class_id, 
        status: MemberStatus.ACTIVE 
      }
    });

    // 3. Send Loop
    const notificationText = `New Announcement: ${dto.title}`;
    for (const member of members) {
      // Don't notify the person who created it
      if (member.user_id !== userId) {
        await this.notificationsService.send(
          member.user_id, 
          userId, 
          notificationText, 
          senderName, 
          senderPhoto
        );
      }
    }

    return { announcement_id: savedAnnouncement.id };
  }

  async updateMaterials(announcementId: number, materials: any[]) {
    // Check if announcement exists
    const announcement = await this.repo.findOne({ 
      where: { id: announcementId} 
    });

    if (!announcement) {
      throw new NotFoundException('Announcement not found');
    }

    // Direct replacement of the array
    announcement.materials = materials;
    
    return this.repo.save(announcement);
  }

  async submitAssignment(userId: number, announcementId: number, uploads: any[]) {
    const announcement = await this.repo.findOne({ where: { id: announcementId } });
    if (!announcement) {
      throw new NotFoundException('Announcement not found');
    }

    let submission = await this.submissionRepo.findOne({
      where: { user_id: userId, announcement_id: announcementId },
    });

    if (submission) {
      // UPDATE
      submission.uploads = uploads;
      submission.updated_at = new Date();
    } else {
      // CREATE
      submission = this.submissionRepo.create({
        user_id: userId,
        announcement_id: announcementId,
        uploads: uploads,
        total_marks: announcement.total_marks || 0,
        marks_secured: null,
        ai_remark: null,
      });
    }

    return this.submissionRepo.save(submission);
  }

  async findAllSubmissions(announcementId: number) {
    // 1. Find Class ID
    const announcement = await this.repo.findOne({ where: { id: announcementId } });
    if (!announcement) {
      throw new NotFoundException('Announcement not found');
    }
    const classId = announcement.class_id;

    // 2. Get Submitted Users
    const submissions = await this.submissionRepo.find({
      where: { announcement_id: announcementId },
      relations: ['user', 'user.profile']
    });
    const submittedUserIds = new Set(submissions.map(s => s.user_id));

    const submittedList = submissions.map(sub => {
      const user = sub.user;
      const profile = user.profile;
      
      return {
        user_id: user.id.toString(),
        first_name: profile?.firstName || '',
        middle_name: profile?.middleName || null,
        last_name: profile?.lastName || '',
        phone: profile?.phone || '',
        email: user.email,
        roll_no: profile?.rollNo || '',
        uploaded: sub.uploads || [],
        grade: sub.marks_secured ? sub.marks_secured.toString() : null
      };
    });

    // 3. Get Pending Users
    const members = await this.memberRepo.find({
      where: { 
        class_id: classId,
        status: MemberStatus.ACTIVE
      },
      relations: ['user', 'user.profile']
    });

    const pendingList = members
      .filter(member => !submittedUserIds.has(member.user_id))
      .map(member => {
        const user = member.user;
        const profile = user.profile;

        return {
          user_id: user.id.toString(),
          first_name: profile?.firstName || '',
          middle_name: profile?.middleName || null,
          last_name: profile?.lastName || '',
          phone: profile?.phone || '',
          email: user.email,
          roll_no: profile?.rollNo || ''
        };
      });

    return {
      submitted: submittedList,
      pending: pendingList
    };
  }

  async gradeSubmission(announcementId: number, userId: number, grade: number) {
    const submission = await this.submissionRepo.findOne({
      where: { announcement_id: announcementId, user_id: userId },
    });

    if (!submission) {
      throw new NotFoundException('Submission not found for this user and announcement');
    }

    submission.marks_secured = grade;

    return this.submissionRepo.save(submission);
  }

  async updateVisibility(id: number, state: AnnouncementState, scheduleTime?: string) {
    const announcement = await this.repo.findOne({ where: { id } });
    if (!announcement) {
      throw new NotFoundException('Announcement not found');
    }
    
    announcement.state = state;

    if (state === AnnouncementState.SCHEDULED && scheduleTime) {
      announcement.scheduled_at = new Date(scheduleTime);
    }

    return this.repo.save(announcement);
  }

  async findPending(classId: number) {
    const announcements = await this.repo.find({
      where: {
        class_id: classId,
        state: In([AnnouncementState.DRAFT, AnnouncementState.SCHEDULED]),
      },
      order: { created_at: 'DESC' },
    });

    const scheduled: any[] = [];
    const drafts: any[] = [];

    for (const a of announcements) {
      if (a.state === AnnouncementState.SCHEDULED) {
        scheduled.push({
          announcement_id: a.id.toString(),
          type: a.type,
          title: a.title,
          scheduled_at: a.scheduled_at,
          state: a.state,
        });
      } else {
        drafts.push({
          announcement_id: a.id.toString(),
          type: a.type,
          title: a.title,
          state: a.state,
          created_at: a.created_at,
        });
      }
    }

    return { scheduled, drafts };
  }

  async remove(id: number) {
    const result = await this.repo.delete(id);
    
    if (result.affected === 0) {
      throw new NotFoundException('Announcement not found');
    }

    return { message: 'Announcement deleted successfully' };
  }

  async updateInfo(id: number, body: { title?: string; description?: string; total_marks?: number; due_at?: string }) {
    const announcement = await this.repo.findOne({ where: { id } });

    if (!announcement) {
      throw new NotFoundException('Announcement not found');
    }

    if (body.title !== undefined) announcement.title = body.title;
    if (body.description !== undefined) announcement.description = body.description;
    if (body.total_marks !== undefined) announcement.total_marks = body.total_marks;
    if (body.due_at !== undefined) announcement.due_at = new Date(body.due_at);

    return this.repo.save(announcement);
  }

  async findAllPublished(classId: number, userId: number) {
    const announcements = await this.repo.find({
      where: { 
        class_id: classId, 
        state: AnnouncementState.PUBLISHED 
      },
      order: { created_at: 'DESC' }, // show newest first
    });

    if (announcements.length === 0) return [];

    const announcementIds = announcements.map(a => a.id);
    const submissions = await this.submissionRepo.find({
      where: {
        user_id: userId,
        announcement_id: In(announcementIds),
      },
    });

    const submissionMap = new Map();
    submissions.forEach(sub => submissionMap.set(sub.announcement_id, sub));

    return announcements.map(a => {
      const submission = submissionMap.get(a.id);
      
      return {
        announcement_id: a.id.toString(),
        owner_id: a.user_id.toString(),
        class_id: a.class_id.toString(),
        quiz_id: a.quiz_id ? a.quiz_id.toString() : null,
        type: a.type,
        state: a.state,
        title: a.title,
        description: a.description,
        materials: a.materials || [],
        due_date: a.due_at,
        scheduled_at: a.scheduled_at,
        total_marks: a.total_marks || 0,
        created_at: a.created_at,
        updated_at: a.updated_at,
        is_assignment_submitted: !!submission, 
        uploaded: submission ? submission.uploads : [], 
        is_quiz_completed: false 
      };
    });
  }
}