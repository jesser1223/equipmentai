import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { createSampleData } from "../src/lib/sample-data";

const prisma = new PrismaClient();

async function main() {
  // Create admin organization + user if they don't exist
  let org = await prisma.organization.findFirst({ where: { name: "EquipmentAI Admin" } });
  if (!org) {
    org = await prisma.organization.create({
      data: { name: "EquipmentAI Admin", status: "Approved" },
    });
  } else if (org.status !== "Approved") {
    org = await prisma.organization.update({
      where: { id: org.id },
      data: { status: "Approved" },
    });
  }

  const adminEmail = "admin@equipmentai.com";
  const existingAdmin = await prisma.user.findUnique({ where: { email: adminEmail } });
  if (!existingAdmin) {
    const passwordHash = await bcrypt.hash("admin123", 10);
    await prisma.user.create({
      data: {
        name: "Admin",
        email: adminEmail,
        passwordHash,
        organizationId: org.id,
      },
    });
    console.log("Admin account created:");
    console.log("  Email:    admin@equipmentai.com");
    console.log("  Password: admin123");
  } else {
    console.log("Admin account already exists.");
  }

  // Seed realistic sample data (the same set the "Try it with sample data" button creates) if the org is empty.
  const equipmentCount = await prisma.equipment.count({ where: { organizationId: org.id } });
  if (equipmentCount === 0) {
    await createSampleData(prisma, org.id, "America/Toronto");
    console.log("Sample customers, machines, jobs and invoices seeded.");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
