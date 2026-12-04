-- CreateTable
CREATE TABLE "image_predictions" (
    "id" SERIAL NOT NULL,
    "image_url" VARCHAR(255) NOT NULL,
    "image_base64" TEXT NOT NULL,
    "result_text" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "image_predictions_pkey" PRIMARY KEY ("id")
);
