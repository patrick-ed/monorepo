package com.patrickdd.admin.service

import com.patrickdd.admin.model.User
import com.patrickdd.admin.repository.UserRepository
import org.springframework.stereotype.Service
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.LocalDateTime

@Service
class OtpService(
    private val userRepository: UserRepository,
    private val emailService: EmailService
) {
    companion object {
        const val MAX_OTP_ATTEMPTS = 5
        private val secureRandom = SecureRandom()
    }

    fun generateAndSendOtp(user: User) {
        val otp = (100000 + secureRandom.nextInt(900000)).toString()
        val expiryDate = LocalDateTime.now().plusMinutes(10) // OTP is valid for 10 minutes

        user.otp = otp
        user.otpExpiryDate = expiryDate
        user.otpFailedAttempts = 0
        userRepository.save(user)

        emailService.sendOtpEmail(user.email, otp)
    }

    fun verifyOtp(username: String, otp: String): Boolean {
        val user = userRepository.findByUsername(username) ?: return false

        val storedOtp = user.otp
        val expiryDate = user.otpExpiryDate
        if (storedOtp == null || expiryDate == null || expiryDate.isBefore(LocalDateTime.now())) {
            if (user.otp != null || user.otpExpiryDate != null || user.otpFailedAttempts != 0) {
                user.otp = null
                user.otpExpiryDate = null
                user.otpFailedAttempts = 0
                userRepository.save(user)
            }
            return false
        }

        val isMatch = MessageDigest.isEqual(
            storedOtp.toByteArray(Charsets.UTF_8),
            otp.toByteArray(Charsets.UTF_8)
        )

        if (!isMatch) {
            user.otpFailedAttempts += 1
            if (user.otpFailedAttempts >= MAX_OTP_ATTEMPTS) {
                user.otp = null
                user.otpExpiryDate = null
                user.otpFailedAttempts = 0
            }
            userRepository.save(user)
            return false
        }

        // Clear OTP after successful verification
        user.otp = null
        user.otpExpiryDate = null
        user.otpFailedAttempts = 0
        userRepository.save(user)

        return true
    }
}
