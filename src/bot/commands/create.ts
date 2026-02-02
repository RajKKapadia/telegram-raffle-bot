import type { Context } from 'grammy';
import type { SessionContext, SessionData } from '../middleware/session.js';

type CreateRaffleStep = NonNullable<SessionData['createRaffle']>['step'];

export async function createCommand(ctx: SessionContext) {
  if (!ctx.from) {
    await ctx.reply('Could not identify user.');
    return;
  }

  // Initialize creation wizard
  ctx.session.createRaffle = {
    step: 'title',
  };

  await ctx.reply(
    '*Create New Raffle*\n\nStep 1/8: What is the title of this raffle?',
    { parse_mode: 'Markdown' }
  );
}

export async function handleCreateRaffleMessage(ctx: SessionContext) {
  if (!ctx.session.createRaffle || !ctx.message?.text) {
    return false;
  }

  const text = ctx.message.text.trim();
  const wizard = ctx.session.createRaffle;

  // Handle cancel
  if (text.toLowerCase() === '/cancel') {
    ctx.session.createRaffle = undefined;
    await ctx.reply('Raffle creation cancelled.');
    return true;
  }

  switch (wizard.step) {
    case 'title':
      if (text.length < 3 || text.length > 100) {
        await ctx.reply('Title must be between 3 and 100 characters. Please try again:');
        return true;
      }
      wizard.title = text;
      wizard.step = 'description';
      await ctx.reply(
        'Step 2/8: Enter a description (or send "skip" to skip):',
        { parse_mode: 'Markdown' }
      );
      break;

    case 'description':
      if (text.toLowerCase() !== 'skip') {
        if (text.length > 500) {
          await ctx.reply('Description must be under 500 characters. Please try again:');
          return true;
        }
        wizard.description = text;
      }
      wizard.step = 'prize';
      await ctx.reply(
        'Step 3/8: What is the prize? (e.g., "$500 cash", "iPhone 15 Pro", or "skip" to skip):',
        { parse_mode: 'Markdown' }
      );
      break;

    case 'prize':
      if (text.toLowerCase() !== 'skip') {
        if (text.length > 500) {
          await ctx.reply('Prize description must be under 500 characters. Please try again:');
          return true;
        }
        wizard.prizeDescription = text;
      }
      wizard.step = 'price';
      await ctx.reply(
        'Step 4/8: What is the ticket price in USD? (e.g., "5.00" or "10"):',
        { parse_mode: 'Markdown' }
      );
      break;

    case 'price':
      const price = parseFloat(text.replace('$', ''));
      if (isNaN(price) || price <= 0 || price > 10000) {
        await ctx.reply('Please enter a valid price between $0.01 and $10,000:');
        return true;
      }
      wizard.ticketPrice = price.toFixed(2);
      wizard.step = 'tickets';
      await ctx.reply(
        'Step 5/8: How many total tickets are available? (1-10000):',
        { parse_mode: 'Markdown' }
      );
      break;

    case 'tickets':
      const totalTickets = parseInt(text, 10);
      if (isNaN(totalTickets) || totalTickets < 1 || totalTickets > 10000) {
        await ctx.reply('Please enter a number between 1 and 10,000:');
        return true;
      }
      wizard.totalTickets = totalTickets;
      wizard.step = 'winners';
      await ctx.reply(
        'Step 6/8: How many winners will be drawn? (1-100):',
        { parse_mode: 'Markdown' }
      );
      break;

    case 'winners':
      const winnerCount = parseInt(text, 10);
      if (isNaN(winnerCount) || winnerCount < 1 || winnerCount > 100) {
        await ctx.reply('Please enter a number between 1 and 100:');
        return true;
      }
      if (winnerCount > (wizard.totalTickets || 1)) {
        await ctx.reply(`Winner count cannot exceed total tickets (${wizard.totalTickets}). Please enter a smaller number:`);
        return true;
      }
      wizard.winnerCount = winnerCount;
      wizard.step = 'type';
      await ctx.reply(
        `Step 7/8: Selection type?

*random* - Each user has equal chance regardless of ticket count
*weighted* - More tickets = higher chance of winning

Reply with "random" or "weighted":`,
        { parse_mode: 'Markdown' }
      );
      break;

    case 'type':
      const selectionType = text.toLowerCase();
      if (selectionType !== 'random' && selectionType !== 'weighted') {
        await ctx.reply('Please enter "random" or "weighted":');
        return true;
      }
      wizard.selectionType = selectionType;
      wizard.step = 'endDate';
      await ctx.reply(
        `Step 8/8: When should this raffle end?

Enter a date/time (e.g., "2024-12-31 18:00") or "skip" for no end date:`,
        { parse_mode: 'Markdown' }
      );
      break;

    case 'endDate':
      if (text.toLowerCase() !== 'skip') {
        const endDate = new Date(text);
        if (isNaN(endDate.getTime())) {
          await ctx.reply('Invalid date format. Please use YYYY-MM-DD HH:MM format or "skip":');
          return true;
        }
        if (endDate <= new Date()) {
          await ctx.reply('End date must be in the future. Please try again:');
          return true;
        }
        wizard.endsAt = endDate.toISOString();
      }
      wizard.step = 'confirm';
      await showConfirmation(ctx);
      break;

    case 'confirm':
      if (text.toLowerCase() === 'yes' || text.toLowerCase() === 'confirm') {
        await createRaffleFromWizard(ctx);
      } else if (text.toLowerCase() === 'no' || text.toLowerCase() === 'cancel') {
        ctx.session.createRaffle = undefined;
        await ctx.reply('Raffle creation cancelled.');
      } else {
        await ctx.reply('Please reply with "yes" to confirm or "no" to cancel:');
      }
      break;
  }

  return true;
}

async function showConfirmation(ctx: SessionContext) {
  const wizard = ctx.session.createRaffle!;
  const endsAtDate = wizard.endsAt ? new Date(wizard.endsAt) : null;

  const message = `
*Review Your Raffle*

*Title:* ${wizard.title}
*Description:* ${wizard.description || '(none)'}
*Prize:* ${wizard.prizeDescription || '(none)'}
*Ticket Price:* $${wizard.ticketPrice}
*Total Tickets:* ${wizard.totalTickets}
*Winners:* ${wizard.winnerCount}
*Selection:* ${wizard.selectionType}
*Ends:* ${endsAtDate ? endsAtDate.toLocaleString() : '(no end date)'}

Reply "yes" to create this raffle or "no" to cancel:
  `.trim();

  await ctx.reply(message, { parse_mode: 'Markdown' });
}

async function createRaffleFromWizard(ctx: SessionContext) {
  const wizard = ctx.session.createRaffle!;
  const { createRaffle } = await import('../../services/raffle.js');

  try {
    const raffle = await createRaffle({
      title: wizard.title!,
      description: wizard.description,
      prizeDescription: wizard.prizeDescription,
      creatorId: BigInt(ctx.from!.id),
      ticketPrice: wizard.ticketPrice!,
      totalTickets: wizard.totalTickets!,
      winnerCount: wizard.winnerCount!,
      selectionType: wizard.selectionType!,
      endsAt: wizard.endsAt ? new Date(wizard.endsAt) : undefined,
    });

    ctx.session.createRaffle = undefined;

    await ctx.reply(
      `*Raffle Created!*\n\nID: \`${raffle.id}\`\nTitle: ${raffle.title}\n\nShare this with users:\n/buy ${raffle.id}\n\nOr use /status ${raffle.id} to view details.`,
      { parse_mode: 'Markdown' }
    );
  } catch (error) {
    console.error('Failed to create raffle:', error);
    await ctx.reply('Failed to create raffle. Please try again.');
  }
}
