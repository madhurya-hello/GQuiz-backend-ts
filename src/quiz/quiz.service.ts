import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { Quiz } from './entities/quiz.entity';
import { QuizSection } from './entities/quiz-section.entity';
import { Question } from './entities/question.entity';
import { QuestionOption } from './entities/question-option.entity';
import { ClassQuiz } from '../classes/entities/class-quiz.entity';
import { ClassMember } from '../classes/entities/class-member.entity';
import { UserRecentActivity, ActivityEntityType } from '../users/entities/user-recent-activity.entity';
import { MemberStatus } from '../classes/entities/class-member.entity';
import { UserProfile } from '../users/entities/user-profile.entity';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class QuizService {
  constructor(
    @InjectRepository(Quiz) private quizRepository: Repository<Quiz>,
    private dataSource: DataSource,
    private notificationsService: NotificationsService,
  ) {}

  async create(createQuizDto: any, userId: number) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Create the Quiz Root
      const quiz = new Quiz();
      quiz.user_id = userId;

      quiz.name = createQuizDto.name;
      quiz.description = createQuizDto.description;
      quiz.status = createQuizDto.status;
      quiz.validity_quiz_start = new Date(createQuizDto.validity_quiz_start);
      quiz.validity_quiz_end = new Date(createQuizDto.validity_quiz_end);
      quiz.quiz_duration = createQuizDto.quiz_duration;
      
      // Calculate Total Marks from Sections
      const incomingSections = createQuizDto.quiz_section?.sections || [];
      
      quiz.total_marks = incomingSections.reduce((sum: number, section: any) => {
        return sum + (Number(section.total_section_marks) || 0);
      }, 0);

      // Merge constraints and violation rules into one JSON blob
      quiz.settings = {
        constraints: createQuizDto.constraints,
        upon_violation: createQuizDto.upon_violation,
      };

      const access = createQuizDto.quiz_access || {};
      
      quiz.allowed_emails = access.allowed_emails || createQuizDto.allowed_emails || [];
      quiz.blocked_emails = access.blocked_emails || createQuizDto.blocked_emails || [];
      quiz.allowed_email_domains = access.allowed_email_domains || createQuizDto.allowed_email_domains || [];
      quiz.blocked_email_domains = access.blocked_email_domains || createQuizDto.blocked_email_domains || [];

      const savedQuiz = await queryRunner.manager.save(quiz);

      const allowedClassIds = access.allowed_classes || createQuizDto.allowed_classes || [];

      let notificationData: any = null;
      
      if (allowedClassIds.length > 0) {
        const classQuizzesToSave = allowedClassIds.map((classId: number) => {
          const cq = new ClassQuiz();
          cq.class_id = classId;
          cq.quiz_id = savedQuiz.id;
          return cq;
        });
        await queryRunner.manager.save(ClassQuiz, classQuizzesToSave);
      }

      // LOG RECENT ACTIVITY
      const targetUserIds = new Set<number>([userId]);

      if (allowedClassIds.length > 0) {
        const activeMembers = await queryRunner.manager.find(ClassMember, {
          where: { 
            class_id: In(allowedClassIds),
            status: MemberStatus.ACTIVE 
          },
          select: ['user_id']
        });
        activeMembers.forEach(member => targetUserIds.add(member.user_id));
      }

      // Create activity records for all unique IDs (Creator + Active Members)
      const activities = Array.from(targetUserIds).map(uId => {
        const activity = new UserRecentActivity();
        activity.user_id = uId;
        activity.entity_type = ActivityEntityType.QUIZ;
        activity.entity_id = savedQuiz.id;
        activity.last_interacted_at = new Date();
        return activity;
      });

      await queryRunner.manager.save(UserRecentActivity, activities);


      // Calculate and Log Emails

      // A. Get emails from Class Members
      let classMemberEmails: string[] = [];
      if (allowedClassIds.length > 0) {
        const members = await queryRunner.manager.find(ClassMember, {
          where: { class_id: In(allowedClassIds) },
          relations: ['user'],
        });
        classMemberEmails = members.map((m) => m.user.email);
      }
      // B. Combine with explicitly allowed emails
      const rawAllowedEmails = access.allowed_emails || createQuizDto.allowed_emails || [];
      const allPotentialEmails = [...rawAllowedEmails, ...classMemberEmails];
      
      // C. Remove Duplicates
      const uniqueEmails = [...new Set(allPotentialEmails)];
      
      // D. Filter out Blocked Emails
      const blockedEmails = access.blocked_emails || createQuizDto.blocked_emails || [];
      const finalEmailList = uniqueEmails.filter(
        (email) => !blockedEmails.includes(email)
      );

      console.log(`Sending emails to: ${finalEmailList.join(', ')}`);


      // Send Notifications

      if (allowedClassIds.length > 0) {
        // 1. Get Sender Info (Using the transaction manager)
        const senderProfile = await queryRunner.manager.findOne(UserProfile, { where: { user_id: userId } });
        const senderName = senderProfile ? `${senderProfile.firstName} ${senderProfile.lastName}` : 'Examiner';
        const senderPhoto = senderProfile?.profilePhotoUrl || null;

        // 2. Get Receivers (Unique users across all allowed classes)
        const members = await queryRunner.manager.find(ClassMember, {
          where: { 
            class_id: In(allowedClassIds),
            status: MemberStatus.ACTIVE 
          }
        });

        // Deduplicate users (in case a student is in 2 math classes assigned the same quiz)
        const uniqueUserIds = [...new Set(members.map(m => m.user_id))];

        // Storing data to use after commit
        notificationData = {
          senderId: userId,
          receiverIds: uniqueUserIds,
          text: `New Quiz: ${createQuizDto.name}`,
          senderName,
          senderPhoto
        };
      }
      

      // Process Sections
      for (const secData of incomingSections) {
        const section = new QuizSection();
        section.quiz = savedQuiz;
        section.section_no = secData.section_no;
        section.section_name = secData.section_name;
        section.total_section_marks = secData.total_section_marks;
        
        // Store section-specific settings in JSON
        section.section_settings = {
          questions_style: secData.questions_style,
          time_limit: secData.time_limit,
          questions_limit: secData.questions_limit,
          shuffle_questions: secData.shuffle_questions,
          shuffle_question_order: secData.shuffle_question_order,
        };

        const savedSection = await queryRunner.manager.save(section);

        // Process Questions
        for (const qData of secData.questions) {
          const question = new Question();
          question.section = savedSection;
          question.question_text = qData.question_text;
          question.image_urls = qData.image_urls;
          question.answer_type = qData.answer_type;
          question.positive_mark = qData.positive_mark;
          question.negative_mark = qData.negative_mark;
          question.is_compulsory = qData.is_compulsory;

          // Store Type-Specific Data (Code config, etc.) in Metadata
          const { code_config, auto_evaluate_using_ai, mcq_type } = qData;
          question.metadata = {
            code_config, 
            auto_evaluate_using_ai,
            mcq_type
          };

          const savedQuestion = await queryRunner.manager.save(question);

          // Process Options (Only for MCQ)
          if (qData.options && qData.options.length > 0) {
            const optionsToSave = qData.options.map((opt) => {
              const option = new QuestionOption();
              option.question = savedQuestion;
              option.option_no = opt.option_no;
              option.text = opt.text;
              option.image_urls = opt.image_urls;
              // Check if this option index is in the correct_options_index array
              option.is_correct = qData.correct_options_index.includes(qData.options.indexOf(opt));
              return option;
            });
            await queryRunner.manager.save(optionsToSave);
          }
        }
      }

      await queryRunner.commitTransaction();

      if (notificationData && notificationData.receiverIds.length > 0) {
        for (const receiverId of notificationData.receiverIds) {
           if (receiverId !== userId) {
             await this.notificationsService.send(
               receiverId,
               notificationData.senderId,
               notificationData.text,
               notificationData.senderName,
               notificationData.senderPhoto
             );
           }
        }
      }

      return { message: 'Quiz created successfully', quiz_id: savedQuiz.id };

    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  async getQuizForAttendance(quizId: number) {
    const quiz = await this.quizRepository.findOne({
      where: { id: quizId },
      relations: [
        'sections', 
        'sections.questions', 
        'sections.questions.options'
      ],
      order: {
        sections: { section_no: 'ASC' }, 
      },
    });

    if (!quiz) {
      throw new NotFoundException('Quiz not found');
    }

    quiz.sections.forEach(section => {
      section.questions.sort((a, b) => a.id - b.id);
      section.questions.forEach(q => {
        if (q.options) {
          q.options.sort((a, b) => a.option_no - b.option_no);
        }
      });
    });

    return {
      name: quiz.name,
      description: quiz.description,
      status: quiz.status,
      validity_quiz_start: quiz.validity_quiz_start,
      validity_quiz_end: quiz.validity_quiz_end,
      quiz_duration: quiz.quiz_duration,
      
      constraints: quiz.settings?.constraints || {},
      upon_violation: quiz.settings?.upon_violation || {},

      quiz_access: {
        allowed_email_domains: quiz.allowed_email_domains || [],
        blocked_email_domains: quiz.blocked_email_domains || [],
        allowed_emails: quiz.allowed_emails || [],
        blocked_emails: quiz.blocked_emails || [],
        allowed_classes: [], 
      },

      quiz_section: {
        quiz_division: quiz.sections.length,
        sections: quiz.sections.map(section => {
          const sSettings = section.section_settings || {};
          
          return {
            section_no: section.section_no,
            section_name: section.section_name,
            total_section_marks: section.total_section_marks,
            
            questions_style: sSettings.questions_style,
            time_limit: sSettings.time_limit,
            questions_limit: sSettings.questions_limit,
            shuffle_questions: sSettings.shuffle_questions,
            shuffle_question_order: sSettings.shuffle_question_order,

            questions: section.questions.map(q => {
              const qMeta = q.metadata || {};

              const correctIndices: number[] = [];
              if (q.options) {
                q.options.forEach((opt, index) => {
                  if (opt.is_correct) correctIndices.push(index);
                });
              }

              const questionObj: any = {
                question_text: q.question_text,
                image_urls: q.image_urls || [],
                is_compulsory: q.is_compulsory,
                positive_mark: q.positive_mark,
                negative_mark: q.negative_mark,
                answer_type: q.answer_type,
                ...qMeta
              };

              if (q.options && q.options.length > 0) {
                questionObj.options = q.options.map(opt => ({
                  option_no: opt.option_no,
                  text: opt.text,
                  image_urls: opt.image_urls || []
                }));
                questionObj.correct_options_index = correctIndices;
              }

              return questionObj;
            })
          };
        })
      }
    };
  }
}